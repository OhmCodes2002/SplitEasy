import type { Prisma } from '@prisma/client';
import {
  simplifyDebts,
  type CreateSettlementInput,
  type GroupBalancesResponse,
  type MemberBalanceItem,
  type SettlementDetail,
  type SettlementListResponse,
  type SuggestedSettlement,
} from '@spliteasy/shared';
import { z } from 'zod';
import { computeGroupNetBalances } from '../../lib/balances.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';

const uuidSchema = z.string().uuid();

const settlementInclude = {
  group: {
    select: { currency: true, archivedAt: true },
  },
  from: {
    select: { id: true, name: true, email: true },
  },
  to: {
    select: { id: true, name: true, email: true },
  },
} satisfies Prisma.SettlementInclude;

type SettlementWithRelations = Prisma.SettlementGetPayload<{
  include: typeof settlementInclude;
}>;

function serializeSettlement(row: SettlementWithRelations): SettlementDetail {
  return {
    id: row.id,
    groupId: row.groupId,
    currency: row.group.currency,
    fromUser: {
      userId: row.from.id,
      name: row.from.name,
      email: row.from.email,
    },
    toUser: {
      userId: row.to.id,
      name: row.to.name,
      email: row.to.email,
    },
    amountMinor: Number(row.amountMinor),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getGroupBalances(groupId: string): Promise<GroupBalancesResponse> {
  const group = await prisma.group.findFirst({
    where: {
      id: groupId,
      archivedAt: null,
    },
    include: {
      members: {
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
        },
      },
    },
  });

  if (!group) {
    throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
  }

  const balancesByGroup = await computeGroupNetBalances([group.id]);
  const netByUser = balancesByGroup.get(group.id) ?? new Map<string, number>();

  const userInfo = new Map<string, { userId: string; name: string; email: string }>();
  for (const m of group.members) {
    userInfo.set(m.userId, {
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
    });
  }

  // Defensive lookup if any historical userId has a non-zero balance entry
  const missingIds = [...netByUser.keys()].filter((uid) => !userInfo.has(uid));
  if (missingIds.length > 0) {
    const extraUsers = await prisma.user.findMany({
      where: { id: { in: missingIds } },
      select: { id: true, name: true, email: true },
    });
    for (const u of extraUsers) {
      userInfo.set(u.id, { userId: u.id, name: u.name, email: u.email });
    }
  }

  const balances: MemberBalanceItem[] = group.members
    .map((m) => ({
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      netBalanceMinor: netByUser.get(m.userId) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.netBalanceMinor - a.netBalanceMinor ||
        a.name.localeCompare(b.name) ||
        a.userId.localeCompare(b.userId),
    );

  const allUserIds = new Set<string>([...group.members.map((m) => m.userId), ...netByUser.keys()]);
  const entries = [...allUserIds].map((uid) => ({
    userId: uid,
    netMinor: netByUser.get(uid) ?? 0,
  }));

  const simplified = simplifyDebts(entries);
  const suggestions: SuggestedSettlement[] = simplified.map((t) => {
    const from = userInfo.get(t.fromUser) ?? {
      userId: t.fromUser,
      name: 'Former member',
      email: '',
    };
    const to = userInfo.get(t.toUser) ?? {
      userId: t.toUser,
      name: 'Former member',
      email: '',
    };
    return {
      fromUser: from,
      toUser: to,
      amountMinor: t.amountMinor,
    };
  });

  return {
    groupId: group.id,
    currency: group.currency,
    balances,
    suggestions,
  };
}

export async function listGroupSettlements(groupId: string): Promise<SettlementListResponse> {
  const rows = await prisma.settlement.findMany({
    where: {
      groupId,
      deletedAt: null,
    },
    include: settlementInclude,
    orderBy: { createdAt: 'desc' },
  });

  return {
    settlements: rows.map(serializeSettlement),
  };
}

export async function createGroupSettlement(
  groupId: string,
  actorId: string,
  input: CreateSettlementInput,
): Promise<SettlementDetail> {
  const members = await prisma.groupMember.findMany({
    where: { groupId },
    select: { userId: true },
  });
  const memberIds = new Set(members.map((m) => m.userId));

  if (!memberIds.has(input.fromUser) || !memberIds.has(input.toUser)) {
    throw new AppError(
      400,
      'INVALID_PARTICIPANT',
      'Both payer and recipient must be members of this group',
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    const settlement = await tx.settlement.create({
      data: {
        groupId,
        fromUser: input.fromUser,
        toUser: input.toUser,
        amountMinor: BigInt(input.amountMinor),
        note: input.note ?? null,
      },
      include: settlementInclude,
    });

    await tx.activity.create({
      data: {
        groupId,
        actorId,
        type: 'SETTLEMENT_CREATED',
        payload: {
          settlementId: settlement.id,
          fromUser: input.fromUser,
          fromName: settlement.from.name,
          toUser: input.toUser,
          toName: settlement.to.name,
          amountMinor: input.amountMinor,
          note: input.note ?? null,
        },
      },
    });

    return settlement;
  });

  return serializeSettlement(created);
}

export async function deleteSettlementById(settlementId: string, actorId: string): Promise<void> {
  const parsedId = uuidSchema.safeParse(settlementId);
  if (!parsedId.success) {
    throw new AppError(400, 'INVALID_SETTLEMENT_ID', 'Invalid settlement identifier');
  }

  const settlement = await prisma.settlement.findFirst({
    where: {
      id: parsedId.data,
      deletedAt: null,
      group: { archivedAt: null },
    },
    include: settlementInclude,
  });

  if (!settlement) {
    throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Settlement not found');
  }

  const membership = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: {
        groupId: settlement.groupId,
        userId: actorId,
      },
    },
  });

  if (!membership) {
    throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
  }

  const isParty = settlement.fromUser === actorId || settlement.toUser === actorId;
  if (!isParty && membership.role !== 'OWNER') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the payer, recipient, or a group owner can undo this settlement',
    );
  }

  await prisma.$transaction([
    prisma.settlement.update({
      where: { id: settlement.id },
      data: { deletedAt: new Date() },
    }),
    prisma.activity.create({
      data: {
        groupId: settlement.groupId,
        actorId,
        type: 'SETTLEMENT_DELETED',
        payload: {
          settlementId: settlement.id,
          fromUser: settlement.fromUser,
          fromName: settlement.from.name,
          toUser: settlement.toUser,
          toName: settlement.to.name,
          amountMinor: Number(settlement.amountMinor),
        },
      },
    }),
  ]);
}
