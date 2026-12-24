import { prisma } from './prisma.js';

/**
 * Computes net balances (in integer minor units) per user for each group in `groupIds`.
 *
 * Formula:
 *   net(user) =   Σ active expenses paid by user
 *               − Σ user's owed shares on active expenses
 *               + Σ active settlements paid by user
 *               − Σ active settlements received by user
 *
 * Positive net => user is owed money; negative net => user owes money.
 */
export async function computeGroupNetBalances(
  groupIds: string[],
): Promise<Map<string, Map<string, number>>> {
  const result = new Map<string, Map<string, number>>();
  if (groupIds.length === 0) {
    return result;
  }

  for (const gid of groupIds) {
    result.set(gid, new Map<string, number>());
  }

  const [paidRows, splitRows, sentRows, receivedRows] = await Promise.all([
    prisma.expense.groupBy({
      by: ['groupId', 'paidBy'],
      where: {
        groupId: { in: groupIds },
        deletedAt: null,
      },
      _sum: { amountMinor: true },
    }),
    prisma.expenseSplit.findMany({
      where: {
        expense: {
          groupId: { in: groupIds },
          deletedAt: null,
        },
      },
      select: {
        userId: true,
        owedMinor: true,
        expense: { select: { groupId: true } },
      },
    }),
    prisma.settlement.groupBy({
      by: ['groupId', 'fromUser'],
      where: {
        groupId: { in: groupIds },
        deletedAt: null,
      },
      _sum: { amountMinor: true },
    }),
    prisma.settlement.groupBy({
      by: ['groupId', 'toUser'],
      where: {
        groupId: { in: groupIds },
        deletedAt: null,
      },
      _sum: { amountMinor: true },
    }),
  ]);

  const addDelta = (groupId: string, userId: string, delta: number) => {
    let groupMap = result.get(groupId);
    if (!groupMap) {
      groupMap = new Map<string, number>();
      result.set(groupId, groupMap);
    }
    groupMap.set(userId, (groupMap.get(userId) ?? 0) + delta);
  };

  for (const row of paidRows) {
    addDelta(row.groupId, row.paidBy, Number(row._sum.amountMinor ?? 0n));
  }

  for (const row of splitRows) {
    addDelta(row.expense.groupId, row.userId, -Number(row.owedMinor));
  }

  for (const row of sentRows) {
    addDelta(row.groupId, row.fromUser, Number(row._sum.amountMinor ?? 0n));
  }

  for (const row of receivedRows) {
    addDelta(row.groupId, row.toUser, -Number(row._sum.amountMinor ?? 0n));
  }

  return result;
}
