import { describe, expect, it } from 'vitest';
import { fromMinorUnits, toMinorUnits } from './money.js';
import { computeSplits } from './split.js';

describe('computeSplits', () => {
  it('splits equally with deterministic remainder distribution regardless of input order', () => {
    const forward = computeSplits(10000, 'EQUAL', [
      { userId: 'u1' },
      { userId: 'u2' },
      { userId: 'u3' },
    ]);
    const reversed = computeSplits(10000, 'EQUAL', [
      { userId: 'u3' },
      { userId: 'u2' },
      { userId: 'u1' },
    ]);

    expect(forward.map((r) => r.owedMinor)).toEqual([3334, 3333, 3333]);
    expect(reversed.find((r) => r.userId === 'u1')?.owedMinor).toBe(3334);
    expect(forward.reduce((s, r) => s + r.owedMinor, 0)).toBe(10000);
  });

  it('validates exact splits sum to total and rejects negative or mismatched totals', () => {
    const ok = computeSplits(1200, 'EXACT', [
      { userId: 'u1', value: 700 },
      { userId: 'u2', value: 500 },
    ]);
    expect(ok.map((r) => r.owedMinor)).toEqual([700, 500]);

    expect(() =>
      computeSplits(1200, 'EXACT', [
        { userId: 'u1', value: 700 },
        { userId: 'u2', value: 400 },
      ]),
    ).toThrow(/must equal total/);

    expect(() =>
      computeSplits(1200, 'EXACT', [
        { userId: 'u1', value: 1300 },
        { userId: 'u2', value: -100 },
      ]),
    ).toThrow(/non-negative integers/);
  });

  it('handles percentage splits summing to 100% and rejects sums != 100%', () => {
    const result = computeSplits(10001, 'PERCENTAGE', [
      { userId: 'u1', value: 33.34 },
      { userId: 'u2', value: 33.33 },
      { userId: 'u3', value: 33.33 },
    ]);
    expect(result.reduce((s, r) => s + r.owedMinor, 0)).toBe(10001);

    expect(() =>
      computeSplits(10000, 'PERCENTAGE', [
        { userId: 'u1', value: 50 },
        { userId: 'u2', value: 40 },
      ]),
    ).toThrow(/must sum to 100%/);
  });

  it('handles share-based splits with largest-remainder rounding and rejects zero shares', () => {
    const result = computeSplits(1000, 'SHARES', [
      { userId: 'u1', value: 2 },
      { userId: 'u2', value: 1 },
      { userId: 'u3', value: 1 },
    ]);
    expect(result.map((r) => r.owedMinor)).toEqual([500, 250, 250]);

    // Fractional remainder check: 100 split 1:1:2 => 25, 25, 50; 101 split 1:1:2 => 25.25, 25.25, 50.5 -> 50.5 gets +1 => 25, 25, 51
    const uneven = computeSplits(101, 'SHARES', [
      { userId: 'u1', value: 1 },
      { userId: 'u2', value: 1 },
      { userId: 'u3', value: 2 },
    ]);
    expect(uneven.map((r) => r.owedMinor)).toEqual([25, 25, 51]);

    expect(() =>
      computeSplits(1000, 'SHARES', [
        { userId: 'u1', value: 0 },
        { userId: 'u2', value: 1 },
      ]),
    ).toThrow(/greater than zero/);
  });

  it('rejects duplicate participants, empty participants, and non-positive totals', () => {
    expect(() => computeSplits(0, 'EQUAL', [{ userId: 'u1' }])).toThrow(/positive integer/);
    expect(() => computeSplits(100, 'EQUAL', [])).toThrow(/At least one participant/);
    expect(() =>
      computeSplits(100, 'EQUAL', [{ userId: 'u1' }, { userId: 'u1' }]),
    ).toThrow(/Duplicate participant/);
  });

  it('round-trips money helpers cleanly', () => {
    expect(toMinorUnits('123.45')).toBe(12345);
    expect(fromMinorUnits(12345)).toBe('123.45');
  });
});
