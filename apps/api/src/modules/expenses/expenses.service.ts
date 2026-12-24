import type { Prisma } from '@prisma/client';
import {
  computeSplits,
  type ComputedSplit,
  type CreateExpenseInput,
  type ExpenseDetail,
  type ExpenseListResponse,
  type ListExpensesQuery,
  type SplitInputItem,
  type SplitType,
  type UpdateExpenseInput,
} from '@spliteasy/shared';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';

const uuidSchema = z.string().uuid();
const MAX_DECIMAL_12_4 = 99_999_999;

const expenseInclude = {
  group: {
    select: { currency: true, archivedAt: true },
  },
  payer: {
    select: { id: true, name: true, email: true },
  },
  creator: {
    select: { id: true, name: true },
  },
  splits: {
    include: {
      user: {
        select: { id: true, name: true, email: true },
      },
    },
  },
} satisfies Prisma.ExpenseInclude;

type ExpenseWithRelations = Prisma.ExpenseGetPayload<{
  include: typeof expenseInclude;
}>;

function serializeExpense(expense: ExpenseWithRelations): ExpenseDetail {
  const sortedSplits = [...expense.splits].sort((a, b) =>
    a.user.name.localeCompare(b.user.name) || a.userId.localeCompare(b.userId),
  );

  return {
    id: expense.id,
    groupId: expense.groupId,
    description: expense.description,
    amountMinor: Number(expense.amountMinor),
    currency: expense.group.currency,
    paidBy: {
      userId: expense.payer.id,
      name: expense.payer.name,
      email: expense.payer.email,
    },
    createdBy: {
      userId: expense.creator.id,
      name: expense.creator.name,
    },
    splitType: expense.splitType,
    expenseDate: expense.expenseDate.toISOString().slice(0, 10),
    category: expense.category,
    createdAt: expense.createdAt.toISOString(),
    splits: sortedSplits.map((s) => ({
      userId: s.userId,
      name: s.user.name,
      email: s.user.email,
      owedMinor: Number(s.owedMinor),
      inputValue:
        expense.splitType === 'EXACT'
          ? Number(s.owedMinor)
          : s.inputValue !== null
            ? Number(s.inputValue)
            : null,
    })),
  };
}

function toSafeDecimalInputValue(splitType: SplitType, item: ComputedSplit): number | null {
  if (item.inputValue === null) {
    return null;
  }
  if (splitType === 'EXACT' && Math.abs(item.inputValue) > MAX_DECIMAL_12_4) {
    return null;
  }
  return item.inputValue;
}

function runSplitEngine(
  amountMinor: number,
  splitType: SplitType,
  splits: SplitInputItem[],
): ComputedSplit[] {
  try {
    return computeSplits(amountMinor, splitType, splits);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid expense splits';
    throw new AppError(400, 'INVALID_SPLITS', message);
  }
}

async function assertParticipantsAreGroupMembers(
  groupId: string,
  paidBy: string,
  splits: SplitInputItem[],
): Promise<void> {
  const members = await prisma.groupMember.findMany({
    where: { groupId },
    select: { userId: true },
  });
  const memberIds = new Set(members.map((m) => m.userId));

  if (!memberIds.has(paidBy)) {
    throw new AppError(400, 'INVALID_PARTICIPANT', 'Payer must be a member of this group');
  }

  for (const s of splits) {
    if (!memberIds.has(s.userId)) {
      throw new AppError(
        400,
        'INVALID_PARTICIPANT',
        'All split participants must be members of this group',
      );
    }
  }
}

async function loadActiveExpenseAndMembership(expenseId: string, actorId: string) {
  const parsedId = uuidSchema.safeParse(expenseId);
  if (!parsedId.success) {
    throw new AppError(400, 'INVALID_EXPENSE_ID', 'Invalid expense identifier');
  }

  const expense = await prisma.expense.findFirst({
    where: {
      id: parsedId.data,
      deletedAt: null,
      group: { archivedAt: null },
    },
    include: expenseInclude,
  });

  if (!expense) {
    throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  }

  const membership = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: {
        groupId: expense.groupId,
        userId: actorId,
      },
    },
  });

  if (!membership) {
    throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
  }

  return { expense, membership };
}

export async function listGroupExpenses(
  groupId: string,
  query: ListExpensesQuery,
): Promise<ExpenseListResponse> {
  const where: Prisma.ExpenseWhereInput = {
    groupId,
    deletedAt: null,
    ...(query.category ? { category: query.category } : {}),
    ...(query.paidBy ? { paidBy: query.paidBy } : {}),
    ...(query.search
      ? {
          description: {
            contains: query.search,
            mode: 'insensitive',
          },
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [total, rows] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      include: expenseInclude,
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    expenses: rows.map(serializeExpense),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasMore: query.page < totalPages,
    },
  };
}

export async function createGroupExpense(
  groupId: string,
  actorId: string,
  input: CreateExpenseInput,
): Promise<ExpenseDetail> {
  await assertParticipantsAreGroupMembers(groupId, input.paidBy, input.splits);
  const computedSplits = runSplitEngine(input.amountMinor, input.splitType, input.splits);

  const created = await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.create({
      data: {
        groupId,
        paidBy: input.paidBy,
        createdBy: actorId,
        description: input.description,
        amountMinor: BigInt(input.amountMinor),
        splitType: input.splitType,
        expenseDate: new Date(`${input.expenseDate}T00:00:00.000Z`),
        category: input.category ?? null,
        splits: {
          create: computedSplits.map((s) => ({
            userId: s.userId,
            owedMinor: BigInt(s.owedMinor),
            inputValue: toSafeDecimalInputValue(input.splitType, s),
          })),
        },
      },
      include: expenseInclude,
    });

    await tx.activity.create({
      data: {
        groupId,
        actorId,
        type: 'EXPENSE_CREATED',
        payload: {
          expenseId: expense.id,
          description: expense.description,
          amountMinor: input.amountMinor,
          splitType: input.splitType,
        },
      },
    });

    return expense;
  });

  return serializeExpense(created);
}

export async function getExpenseById(expenseId: string, actorId: string): Promise<ExpenseDetail> {
  const { expense } = await loadActiveExpenseAndMembership(expenseId, actorId);
  return serializeExpense(expense);
}

export async function updateExpenseById(
  expenseId: string,
  actorId: string,
  input: UpdateExpenseInput,
): Promise<ExpenseDetail> {
  const { expense, membership } = await loadActiveExpenseAndMembership(expenseId, actorId);

  if (expense.createdBy !== actorId && membership.role !== 'OWNER') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the expense creator or a group owner can edit this expense',
    );
  }

  const nextDescription = input.description ?? expense.description;
  const nextAmountMinor = input.amountMinor ?? Number(expense.amountMinor);
  const nextPaidBy = input.paidBy ?? expense.paidBy;
  const nextSplitType: SplitType = input.splitType ?? expense.splitType;
  const nextExpenseDate = input.expenseDate ?? expense.expenseDate.toISOString().slice(0, 10);
  const nextCategory = input.category !== undefined ? input.category : expense.category;

  const fallbackSplits: SplitInputItem[] = expense.splits.map((s) => ({
    userId: s.userId,
    value:
      expense.splitType === 'EQUAL'
        ? undefined
        : expense.splitType === 'EXACT'
          ? Number(s.owedMinor)
          : s.inputValue !== null
            ? Number(s.inputValue)
            : undefined,
  }));

  const nextSplitsInput = input.splits ?? fallbackSplits;

  await assertParticipantsAreGroupMembers(expense.groupId, nextPaidBy, nextSplitsInput);
  const computedSplits = runSplitEngine(nextAmountMinor, nextSplitType, nextSplitsInput);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.expenseSplit.deleteMany({
      where: { expenseId: expense.id },
    });

    const saved = await tx.expense.update({
      where: { id: expense.id },
      data: {
        description: nextDescription,
        amountMinor: BigInt(nextAmountMinor),
        paidBy: nextPaidBy,
        splitType: nextSplitType,
        expenseDate: new Date(`${nextExpenseDate}T00:00:00.000Z`),
        category: nextCategory ?? null,
        splits: {
          create: computedSplits.map((s) => ({
            userId: s.userId,
            owedMinor: BigInt(s.owedMinor),
            inputValue: toSafeDecimalInputValue(nextSplitType, s),
          })),
        },
      },
      include: expenseInclude,
    });

    await tx.activity.create({
      data: {
        groupId: expense.groupId,
        actorId,
        type: 'EXPENSE_UPDATED',
        payload: {
          expenseId: saved.id,
          description: saved.description,
          amountMinor: nextAmountMinor,
          splitType: nextSplitType,
        },
      },
    });

    return saved;
  });

  return serializeExpense(updated);
}

export async function deleteExpenseById(expenseId: string, actorId: string): Promise<void> {
  const { expense, membership } = await loadActiveExpenseAndMembership(expenseId, actorId);

  if (expense.createdBy !== actorId && membership.role !== 'OWNER') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the expense creator or a group owner can delete this expense',
    );
  }

  await prisma.$transaction([
    prisma.expense.update({
      where: { id: expense.id },
      data: { deletedAt: new Date() },
    }),
    prisma.activity.create({
      data: {
        groupId: expense.groupId,
        actorId,
        type: 'EXPENSE_DELETED',
        payload: {
          expenseId: expense.id,
          description: expense.description,
          amountMinor: Number(expense.amountMinor),
        },
      },
    }),
  ]);
}
