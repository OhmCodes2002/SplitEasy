import { describe, expect, it } from 'vitest';
import { simplifyDebts } from './simplify.js';

describe('simplifyDebts', () => {
  it('returns empty transfers when all members are settled', () => {
    expect(
      simplifyDebts([
        { userId: 'u1', netMinor: 0 },
        { userId: 'u2', netMinor: 0 },
      ]),
    ).toEqual([]);
  });

  it('collapses a chain A -> B -> C into a single transfer A -> C', () => {
    // A owes 500 (-500), B owes 500 and is owed 500 (0), C is owed 500 (+500)
    const transfers = simplifyDebts([
      { userId: 'uA', netMinor: -500 },
      { userId: 'uB', netMinor: 0 },
      { userId: 'uC', netMinor: 500 },
    ]);

    expect(transfers).toEqual([{ fromUser: 'uA', toUser: 'uC', amountMinor: 500 }]);
  });

  it('produces at most n - 1 transfers and preserves every user net balance', () => {
    const entries = [
      { userId: 'u1', netMinor: 4500 },
      { userId: 'u2', netMinor: 2500 },
      { userId: 'u3', netMinor: -3000 },
      { userId: 'u4', netMinor: -1800 },
      { userId: 'u5', netMinor: -2200 },
    ];

    const transfers = simplifyDebts(entries);
    expect(transfers.length).toBeLessThanOrEqual(entries.length - 1);

    // Apply transfers and verify every balance becomes 0
    const after = new Map(entries.map((e) => [e.userId, e.netMinor]));
    for (const t of transfers) {
      expect(t.amountMinor).toBeGreaterThan(0);
      after.set(t.fromUser, (after.get(t.fromUser) ?? 0) + t.amountMinor);
      after.set(t.toUser, (after.get(t.toUser) ?? 0) - t.amountMinor);
    }

    for (const val of after.values()) {
      expect(val).toBe(0);
    }
  });

  it('is deterministic regardless of input array order', () => {
    const a = simplifyDebts([
      { userId: 'u1', netMinor: 1000 },
      { userId: 'u2', netMinor: -500 },
      { userId: 'u3', netMinor: -500 },
    ]);
    const b = simplifyDebts([
      { userId: 'u3', netMinor: -500 },
      { userId: 'u1', netMinor: 1000 },
      { userId: 'u2', netMinor: -500 },
    ]);
    expect(a).toEqual(b);
  });

  it('throws when Σ netMinor != 0 or non-integer', () => {
    expect(() =>
      simplifyDebts([
        { userId: 'u1', netMinor: 500 },
        { userId: 'u2', netMinor: -400 },
      ]),
    ).toThrow(/invariant violated/);

    expect(() =>
      simplifyDebts([
        { userId: 'u1', netMinor: 12.5 },
        { userId: 'u2', netMinor: -12.5 },
      ]),
    ).toThrow(/integers/);
  });
});
