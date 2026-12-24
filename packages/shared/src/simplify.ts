export interface NetBalanceEntry {
  userId: string;
  netMinor: number;
}

export interface SimplifiedTransfer {
  fromUser: string;
  toUser: string;
  amountMinor: number;
}

/**
 * Greedy min-cash-flow debt simplification.
 *
 * Repeatedly matches the largest creditor (positive netMinor) with the largest debtor
 * (negative netMinor) and settles `min(credit, |debt|)`.
 *
 * Guarantees:
 * - Requires integer minor units summing to 0 (`Σ netMinor === 0`).
 * - Produces at most `n - 1` transfers.
 * - Deterministic tie-breaking by `userId` ascending.
 */
export function simplifyDebts(entries: NetBalanceEntry[]): SimplifiedTransfer[] {
  let sum = 0;
  const creditors: Array<{ userId: string; amount: number }> = [];
  const debtors: Array<{ userId: string; amount: number }> = [];

  for (const entry of entries) {
    if (!Number.isInteger(entry.netMinor)) {
      throw new Error('Net balances must be integers in minor units');
    }
    sum += entry.netMinor;
    if (entry.netMinor > 0) {
      creditors.push({ userId: entry.userId, amount: entry.netMinor });
    } else if (entry.netMinor < 0) {
      debtors.push({ userId: entry.userId, amount: Math.abs(entry.netMinor) });
    }
  }

  if (sum !== 0) {
    throw new Error(`Net balances invariant violated: expected sum 0, got ${sum}`);
  }

  const transfers: SimplifiedTransfer[] = [];

  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
    debtors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

    const topCreditor = creditors[0]!;
    const topDebtor = debtors[0]!;
    const settled = Math.min(topCreditor.amount, topDebtor.amount);

    transfers.push({
      fromUser: topDebtor.userId,
      toUser: topCreditor.userId,
      amountMinor: settled,
    });

    topCreditor.amount -= settled;
    topDebtor.amount -= settled;

    if (topCreditor.amount === 0) {
      creditors.shift();
    }
    if (topDebtor.amount === 0) {
      debtors.shift();
    }
  }

  return transfers;
}
