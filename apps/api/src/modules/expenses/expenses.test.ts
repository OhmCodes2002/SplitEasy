import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';

const app = createApp();
const TEST_DOMAIN = '@expenses-test.spliteasy.local';

async function registerTestUser(prefix: string, name: string) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      name,
      email: `${prefix}${TEST_DOMAIN}`,
      password: 'password123',
    });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken as string,
    user: res.body.user as { id: string; email: string; name: string },
  };
}

async function cleanupTestDomain() {
  const testUsers = await prisma.user.findMany({
    where: { email: { endsWith: TEST_DOMAIN } },
    select: { id: true },
  });
  const ids = testUsers.map((u) => u.id);
  if (ids.length > 0) {
    await prisma.group.deleteMany({
      where: { createdBy: { in: ids } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: ids } },
    });
  }
}

describe('Expenses & custom splits integration', () => {
  beforeEach(async () => {
    await cleanupTestDomain();
  });

  afterAll(async () => {
    await cleanupTestDomain();
    await prisma.$disconnect();
  });

  it('creates EQUAL, EXACT, PERCENTAGE, and SHARES expenses and keeps Σ net == 0', async () => {
    const alice = await registerTestUser('alice', 'Alice');
    const bob = await registerTestUser('bob', 'Bob');
    const charu = await registerTestUser('charu', 'Charu');

    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Goa Trip' });
    const groupId = groupRes.body.group.id as string;

    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: bob.user.email });
    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: charu.user.email });

    // 1. EQUAL: ₹100.00 (10000) split 3 ways => 3334 + 3333 + 3333
    const equalRes = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'Airport Cab',
        amountMinor: 10000,
        paidBy: alice.user.id,
        splitType: 'EQUAL',
        splits: [
          { userId: alice.user.id },
          { userId: bob.user.id },
          { userId: charu.user.id },
        ],
        expenseDate: '2026-12-01',
        category: 'Transport',
      });
    expect(equalRes.status).toBe(201);
    expect(
      equalRes.body.expense.splits.reduce(
        (sum: number, s: { owedMinor: number }) => sum + s.owedMinor,
        0,
      ),
    ).toBe(10000);

    // 2. EXACT (including large amount > 100,000,000 minor units to test Decimal safety)
    const exactRes = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'Luxury Villa Booking',
        amountMinor: 120_000_000,
        paidBy: bob.user.id,
        splitType: 'EXACT',
        splits: [
          { userId: alice.user.id, value: 50_000_000 },
          { userId: bob.user.id, value: 40_000_000 },
          { userId: charu.user.id, value: 30_000_000 },
        ],
        expenseDate: '2026-12-02',
        category: 'Accommodation',
      });
    expect(exactRes.status).toBe(201);
    expect(exactRes.body.expense.amountMinor).toBe(120_000_000);

    // 3. PERCENTAGE: 50% / 30% / 20% of ₹500.00 (50000)
    const pctRes = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'Seafood Dinner',
        amountMinor: 50000,
        paidBy: charu.user.id,
        splitType: 'PERCENTAGE',
        splits: [
          { userId: alice.user.id, value: 50 },
          { userId: bob.user.id, value: 30 },
          { userId: charu.user.id, value: 20 },
        ],
        expenseDate: '2026-12-03',
        category: 'Food & Drink',
      });
    expect(pctRes.status).toBe(201);

    // 4. SHARES: 2:1:1 of ₹100.00 (10000) => 5000 / 2500 / 2500
    const sharesRes = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'Scooter Rental',
        amountMinor: 10000,
        paidBy: alice.user.id,
        splitType: 'SHARES',
        splits: [
          { userId: alice.user.id, value: 2 },
          { userId: bob.user.id, value: 1 },
          { userId: charu.user.id, value: 1 },
        ],
        expenseDate: '2026-12-04',
        category: 'Transport',
      });
    expect(sharesRes.status).toBe(201);

    // Check group member net balances invariant: Σ net === 0
    const detailRes = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(detailRes.status).toBe(200);
    const sumNet = (detailRes.body.group.members as Array<{ netBalanceMinor: number }>).reduce(
      (acc, m) => acc + m.netBalanceMinor,
      0,
    );
    expect(sumNet).toBe(0);

    // Verify filtering & pagination on GET /api/groups/:id/expenses
    const transportList = await request(app)
      .get(`/api/groups/${groupId}/expenses?category=Transport`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(transportList.status).toBe(200);
    expect(transportList.body.expenses).toHaveLength(2);

    const searchList = await request(app)
      .get(`/api/groups/${groupId}/expenses?search=seafood`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(searchList.status).toBe(200);
    expect(searchList.body.expenses).toHaveLength(1);
    expect(searchList.body.expenses[0].description).toBe('Seafood Dinner');
  });

  it('rejects invalid split totals and non-member participants with 400', async () => {
    const alice = await registerTestUser('alice2', 'Alice');
    const bob = await registerTestUser('bob2', 'Bob');
    const outsider = await registerTestUser('outsider2', 'Outsider');

    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Flat Bills' });
    const groupId = groupRes.body.group.id as string;

    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: bob.user.email });

    // Mismatched EXACT sum
    const badExact = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'WiFi',
        amountMinor: 1000,
        paidBy: alice.user.id,
        splitType: 'EXACT',
        splits: [
          { userId: alice.user.id, value: 400 },
          { userId: bob.user.id, value: 400 },
        ],
        expenseDate: '2026-12-05',
      });
    expect(badExact.status).toBe(400);
    expect(badExact.body.error.code).toBe('INVALID_SPLITS');

    // Non-member in splits
    const badParticipant = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'Electricity',
        amountMinor: 1000,
        paidBy: alice.user.id,
        splitType: 'EQUAL',
        splits: [{ userId: alice.user.id }, { userId: outsider.user.id }],
        expenseDate: '2026-12-05',
      });
    expect(badParticipant.status).toBe(400);
    expect(badParticipant.body.error.code).toBe('INVALID_PARTICIPANT');
  });

  it('enforces creator-or-owner permissions on PATCH/DELETE and recomputes splits + balances', async () => {
    const alice = await registerTestUser('alice3', 'Alice Owner');
    const bob = await registerTestUser('bob3', 'Bob Creator');
    const charu = await registerTestUser('charu3', 'Charu Member');
    const outsider = await registerTestUser('outsider3', 'Outsider');

    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Weekend Group' });
    const groupId = groupRes.body.group.id as string;

    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: bob.user.email });
    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: charu.user.email });

    // Bob (regular member) creates an expense
    const created = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        description: 'Lunch',
        amountMinor: 9000,
        paidBy: bob.user.id,
        splitType: 'EQUAL',
        splits: [
          { userId: alice.user.id },
          { userId: bob.user.id },
          { userId: charu.user.id },
        ],
        expenseDate: '2026-12-06',
      });
    expect(created.status).toBe(201);
    const expenseId = created.body.expense.id as string;

    // Outsider cannot GET
    const outsiderGet = await request(app)
      .get(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outsiderGet.status).toBe(403);

    // Charu (neither creator nor owner) cannot PATCH or DELETE
    const charuPatch = await request(app)
      .patch(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${charu.token}`)
      .send({ description: 'Unauthorized Edit' });
    expect(charuPatch.status).toBe(403);

    const charuDelete = await request(app)
      .delete(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${charu.token}`);
    expect(charuDelete.status).toBe(403);

    // Bob (creator) CAN edit and change splitType + amount, and splits are recomputed
    const bobPatch = await request(app)
      .patch(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        description: 'Brunch Updated',
        amountMinor: 12000,
        splitType: 'EXACT',
        splits: [
          { userId: alice.user.id, value: 5000 },
          { userId: bob.user.id, value: 4000 },
          { userId: charu.user.id, value: 3000 },
        ],
      });
    expect(bobPatch.status).toBe(200);
    expect(bobPatch.body.expense.description).toBe('Brunch Updated');
    expect(bobPatch.body.expense.amountMinor).toBe(12000);
    expect(bobPatch.body.expense.splitType).toBe('EXACT');

    // Alice (group OWNER) CAN soft-delete Bob's expense, resetting group balances to 0
    const ownerDelete = await request(app)
      .delete(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(ownerDelete.status).toBe(204);

    const getDeleted = await request(app)
      .get(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(getDeleted.status).toBe(404);

    const groupAfterDelete = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    for (const m of groupAfterDelete.body.group.members as Array<{ netBalanceMinor: number }>) {
      expect(m.netBalanceMinor).toBe(0);
    }
  });
});
