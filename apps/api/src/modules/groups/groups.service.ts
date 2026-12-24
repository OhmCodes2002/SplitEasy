import crypto from 'node:crypto';
import type { GroupRole } from '@prisma/client';
import type {
  AcceptInviteResponse,
  AddGroupMemberInput,
  CreateGroupInput,
  GroupDetail,
  GroupInviteResponse,
  GroupMemberDetail,
  GroupSummary,
  UpdateGroupInput,
} from '@spliteasy/shared';
import { z } from 'zod';
import { computeGroupNetBalances } from '../../lib/balances.js';
import { hashToken } from '../../lib/jwt.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';

const INVITE_TTL_DAYS = 7;
const uuidSchema = z.string().uuid();

export async function listUserGroups(userId: string): Promise<GroupSummary[]> {
  const memberships = await prisma.groupMember.findMany({
    where: {
      userId,
      group: { archivedAt: null },
    },
    include: {
      group: {
        include: {
          _count: {
            select: { members: true },
          },
        },
      },
    },
    orderBy: {
      group: { createdAt: 'desc' },
    },
  });

  const groupIds = memberships.map((m) => m.groupId);
  const balancesByGroup = await computeGroupNetBalances(groupIds);

  return memberships.map((m) => ({
    id: m.group.id,
    name: m.group.name,
    currency: m.group.currency,
    createdBy: m.group.createdBy,
    createdAt: m.group.createdAt.toISOString(),
    role: m.role,
    memberCount: m.group._count.members,
    myNetBalanceMinor: balancesByGroup.get(m.groupId)?.get(userId) ?? 0,
  }));
}

export async function getGroupDetail(groupId: string, currentUserId: string): Promise<GroupDetail> {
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

  const currentMember = group.members.find((m) => m.userId === currentUserId);
  if (!currentMember) {
    throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
  }

  const balancesByGroup = await computeGroupNetBalances([group.id]);
  const groupBalances = balancesByGroup.get(group.id) ?? new Map<string, number>();

  const sortedMembers = [...group.members].sort((a, b) => {
    if (a.role !== b.role) {
      return a.role === 'OWNER' ? -1 : 1;
    }
    return a.joinedAt.getTime() - b.joinedAt.getTime();
  });

  const members: GroupMemberDetail[] = sortedMembers.map((m) => ({
    userId: m.userId,
    name: m.user.name,
    email: m.user.email,
    role: m.role,
    joinedAt: m.joinedAt.toISOString(),
    netBalanceMinor: groupBalances.get(m.userId) ?? 0,
  }));

  return {
    id: group.id,
    name: group.name,
    currency: group.currency,
    createdBy: group.createdBy,
    createdAt: group.createdAt.toISOString(),
    archivedAt: group.archivedAt ? group.archivedAt.toISOString() : null,
    myRole: currentMember.role,
    myNetBalanceMinor: groupBalances.get(currentUserId) ?? 0,
    members,
  };
}

export async function createGroup(userId: string, input: CreateGroupInput): Promise<GroupDetail> {
  const group = await prisma.$transaction(async (tx) => {
    const created = await tx.group.create({
      data: {
        name: input.name,
        currency: input.currency,
        createdBy: userId,
      },
    });

    await tx.groupMember.create({
      data: {
        groupId: created.id,
        userId,
        role: 'OWNER',
      },
    });

    await tx.activity.create({
      data: {
        groupId: created.id,
        actorId: userId,
        type: 'GROUP_CREATED',
        payload: { name: created.name, currency: created.currency },
      },
    });

    return created;
  });

  return getGroupDetail(group.id, userId);
}

export async function updateGroup(
  groupId: string,
  actorId: string,
  input: UpdateGroupInput,
): Promise<GroupDetail> {
  await prisma.$transaction(async (tx) => {
    await tx.group.update({
      where: { id: groupId },
      data: { name: input.name },
    });

    await tx.activity.create({
      data: {
        groupId,
        actorId,
        type: 'GROUP_RENAMED',
        payload: { name: input.name },
      },
    });
  });

  return getGroupDetail(groupId, actorId);
}

export async function archiveGroup(groupId: string, actorId: string): Promise<void> {
  await prisma.$transaction([
    prisma.group.update({
      where: { id: groupId },
      data: { archivedAt: new Date() },
    }),
    prisma.activity.create({
      data: {
        groupId,
        actorId,
        type: 'GROUP_ARCHIVED',
        payload: {},
      },
    }),
  ]);
}

export async function addMemberByEmail(
  groupId: string,
  actorId: string,
  input: AddGroupMemberInput,
): Promise<GroupMemberDetail> {
  const targetUser = await prisma.user.findUnique({
    where: { email: input.email },
  });
  if (!targetUser) {
    throw new AppError(
      404,
      'USER_NOT_FOUND',
      'No SplitEasy account found with that email. Share an invite link so they can sign up and join.',
    );
  }

  const existing = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: {
        groupId,
        userId: targetUser.id,
      },
    },
  });
  if (existing) {
    throw new AppError(409, 'ALREADY_MEMBER', 'This user is already a member of the group');
  }

  const created = await prisma.$transaction(async (tx) => {
    const member = await tx.groupMember.create({
      data: {
        groupId,
        userId: targetUser.id,
        role: 'MEMBER',
      },
    });

    await tx.activity.create({
      data: {
        groupId,
        actorId,
        type: 'MEMBER_ADDED',
        payload: { userId: targetUser.id, name: targetUser.name, email: targetUser.email },
      },
    });

    return member;
  });

  const balancesByGroup = await computeGroupNetBalances([groupId]);
  const netBalanceMinor = balancesByGroup.get(groupId)?.get(targetUser.id) ?? 0;

  return {
    userId: targetUser.id,
    name: targetUser.name,
    email: targetUser.email,
    role: created.role,
    joinedAt: created.joinedAt.toISOString(),
    netBalanceMinor,
  };
}

export async function removeMember(
  groupId: string,
  actorId: string,
  actorRole: GroupRole,
  targetUserId: string,
): Promise<void> {
  const parsedId = uuidSchema.safeParse(targetUserId);
  if (!parsedId.success) {
    throw new AppError(400, 'INVALID_USER_ID', 'Invalid user identifier');
  }

  if (actorRole !== 'OWNER' && actorId !== targetUserId) {
    throw new AppError(
      403,
      'OWNER_REQUIRED',
      'Only a group owner can remove another member from the group',
    );
  }

  const targetMembership = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: {
        groupId,
        userId: targetUserId,
      },
    },
    include: {
      user: { select: { name: true, email: true } },
    },
  });

  if (!targetMembership) {
    throw new AppError(404, 'MEMBER_NOT_FOUND', 'User is not a member of this group');
  }

  if (targetMembership.role === 'OWNER') {
    const ownerCount = await prisma.groupMember.count({
      where: { groupId, role: 'OWNER' },
    });
    if (ownerCount <= 1) {
      throw new AppError(
        400,
        'CANNOT_REMOVE_LAST_OWNER',
        'Cannot remove the only group owner. Archive the group instead.',
      );
    }
  }

  const balancesByGroup = await computeGroupNetBalances([groupId]);
  const targetBalance = balancesByGroup.get(groupId)?.get(targetUserId) ?? 0;
  if (targetBalance !== 0) {
    throw new AppError(
      409,
      'NON_ZERO_BALANCE',
      'Member cannot be removed until their group balance is settled to zero',
    );
  }

  await prisma.$transaction([
    prisma.groupMember.delete({
      where: {
        groupId_userId: {
          groupId,
          userId: targetUserId,
        },
      },
    }),
    prisma.activity.create({
      data: {
        groupId,
        actorId,
        type: 'MEMBER_REMOVED',
        payload: {
          userId: targetUserId,
          name: targetMembership.user.name,
          email: targetMembership.user.email,
        },
      },
    }),
  ]);
}

export async function createGroupInvite(groupId: string): Promise<GroupInviteResponse> {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.groupInvite.create({
    data: {
      groupId,
      tokenHash,
      expiresAt,
    },
  });

  return {
    token: rawToken,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function acceptGroupInvite(
  rawToken: string,
  userId: string,
): Promise<AcceptInviteResponse> {
  const trimmed = rawToken.trim();
  if (!trimmed) {
    throw new AppError(400, 'INVALID_INVITE', 'Invite token is required');
  }

  const tokenHash = hashToken(trimmed);
  const invite = await prisma.groupInvite.findUnique({
    where: { tokenHash },
    include: { group: true },
  });

  if (!invite) {
    throw new AppError(404, 'INVITE_NOT_FOUND', 'Invite link is invalid');
  }

  if (invite.group.archivedAt !== null) {
    throw new AppError(410, 'GROUP_ARCHIVED', 'This group has been archived');
  }

  if (invite.expiresAt <= new Date()) {
    throw new AppError(410, 'INVITE_EXPIRED', 'This invite link has expired');
  }

  const existing = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: {
        groupId: invite.groupId,
        userId,
      },
    },
  });

  if (existing) {
    return {
      groupId: invite.group.id,
      groupName: invite.group.name,
      alreadyMember: true,
    };
  }

  await prisma.$transaction([
    prisma.groupMember.create({
      data: {
        groupId: invite.groupId,
        userId,
        role: 'MEMBER',
      },
    }),
    prisma.activity.create({
      data: {
        groupId: invite.groupId,
        actorId: userId,
        type: 'MEMBER_JOINED_VIA_INVITE',
        payload: {},
      },
    }),
  ]);

  return {
    groupId: invite.group.id,
    groupName: invite.group.name,
    alreadyMember: false,
  };
}
