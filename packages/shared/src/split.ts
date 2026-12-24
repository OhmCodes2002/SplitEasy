export type SplitType = 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';

export interface SplitInputItem {
  userId: string;
  /**
   * Meaning depends on SplitType:
   * - EQUAL: ignored (optional)
   * - EXACT: amount in minor units (integer > 0 or >= 0)
   * - PERCENTAGE: percentage up to 2 decimal places (e.g. 33.33)
   * - SHARES: positive weight (e.g. 1, 2, 1.5)
   */
  value?: number;
}

export interface ComputedSplit {
  userId: string;
  owedMinor: number;
  inputValue: number | null;
}

/**
 * Allocates `totalMinor` across weights using the largest-remainder method.
 * Ties are broken deterministically by `userId` ascending so results are reproducible.
 */
function allocateByWeights(
  totalMinor: number,
  items: Array<{ userId: string; weight: number; inputValue: number | null }>,
): ComputedSplit[] {
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight <= 0) {
    throw new Error('Total weight must be greater than zero');
  }

  const rawShares = items.map((item) => {
    const exact = (totalMinor * item.weight) / totalWeight;
    const floored = Math.floor(exact);
    return {
      userId: item.userId,
      inputValue: item.inputValue,
      floored,
      remainder: exact - floored,
    };
  });

  const allocated = rawShares.reduce((sum, item) => sum + item.floored, 0);
  const leftover = totalMinor - allocated;

  const sortedForRemainder = [...rawShares].sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder - a.remainder;
    }
    return a.userId.localeCompare(b.userId);
  });

  const bonusSet = new Set(sortedForRemainder.slice(0, leftover).map((x) => x.userId));

  return rawShares.map((item) => ({
    userId: item.userId,
    owedMinor: item.floored + (bonusSet.has(item.userId) ? 1 : 0),
    inputValue: item.inputValue,
  }));
}

/**
 * Computes deterministic, sum-preserving expense splits in integer minor units.
 */
export function computeSplits(
  totalMinor: number,
  splitType: SplitType,
  items: SplitInputItem[],
): ComputedSplit[] {
  if (!Number.isInteger(totalMinor) || totalMinor <= 0) {
    throw new Error('Expense amount must be a positive integer in minor units');
  }
  if (items.length === 0) {
    throw new Error('At least one participant is required');
  }

  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.userId)) {
      throw new Error(`Duplicate participant: ${item.userId}`);
    }
    seen.add(item.userId);
  }

  switch (splitType) {
    case 'EQUAL': {
      return allocateByWeights(
        totalMinor,
        items.map((item) => ({ userId: item.userId, weight: 1, inputValue: null })),
      );
    }

    case 'EXACT': {
      let sum = 0;
      const result: ComputedSplit[] = items.map((item) => {
        const val = item.value ?? -1;
        if (!Number.isInteger(val) || val < 0) {
          throw new Error('Exact split values must be non-negative integers in minor units');
        }
        sum += val;
        return {
          userId: item.userId,
          owedMinor: val,
          inputValue: val,
        };
      });
      if (sum !== totalMinor) {
        throw new Error(`Exact split sum (${sum}) must equal total (${totalMinor})`);
      }
      return result;
    }

    case 'PERCENTAGE': {
      const scaled = items.map((item) => {
        const val = item.value ?? -1;
        if (!Number.isFinite(val) || val < 0) {
          throw new Error('Percentage values must be non-negative numbers');
        }
        // Represent percentages in basis points (100.00% = 10000) to avoid float drift
        const bps = Math.round(val * 100);
        return { userId: item.userId, weight: bps, inputValue: val };
      });
      const totalBps = scaled.reduce((sum, x) => sum + x.weight, 0);
      if (totalBps !== 10000) {
        throw new Error(`Percentages must sum to 100% (got ${(totalBps / 100).toFixed(2)}%)`);
      }
      return allocateByWeights(totalMinor, scaled);
    }

    case 'SHARES': {
      const weighted = items.map((item) => {
        const val = item.value ?? 0;
        if (!Number.isFinite(val) || val <= 0) {
          throw new Error('Share weights must be greater than zero');
        }
        return { userId: item.userId, weight: val, inputValue: val };
      });
      return allocateByWeights(totalMinor, weighted);
    }
  }
}
