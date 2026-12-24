import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';

const app = createApp();
const TEST_DOMAIN = '@activity-test.spliteasy.local';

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

describe('Activity feed integration', () => {
  beforeEach(async () => {
    await cleanupTestDomain();
  });

  afterAll(async () => {
    await cleanupTestDomain();
    await prisma.$disconnect();
  });

  it('records group, member, expense, and settlement events, paginates, and blocks non-members', async () => {
    const alice = await registerTestUser('alice', 'Alice');
    const bob = await registerTestUser('bob', 'Bob');
    const outsider = await registerTestUser('outsider', 'Outsider');

    // 1) GROUP_CREATED
    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Coorg Trip' });
    const groupId = groupRes.body.group.id as string;

    // 2) MEMBER_ADDED
    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: bob.user.email });

    // 3) EXPENSE_CREATED
    const expRes = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'Coffee Estate Homestay',
        amountMinor: 600000,
        paidBy: alice.user.id,
        splitType: 'EQUAL',
        splits: [{ userId: alice.user.id }, { userId: bob.user.id }],
        expenseDate: '2026-12-12',
      });
    const expenseId = expRes.body.expense.id as string;

    // 4) EXPENSE_UPDATED
    await request(app)
      .patch(`/api/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ description: 'Coffee Estate Homestay (2 nights)' });

    // 5) SETTLEMENT_CREATED
    const settleRes = await request(app)
      .post(`/api/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        fromUser: bob.user.id,
        toUser: alice.user.id,
        amountMinor: 300000,
        note: 'UPI',
      });
    const settlementId = settleRes.body.settlement.id as string;

    // 6) SETTLEMENT_DELETED
    await request(app)
      .delete(`/api/settlements/${settlementId}`)
      .set('Authorization', `Bearer ${bob.token}`);

    // Outsider gets 403
    const forbidden = await request(app)
      .get(`/api/groups/${groupId}/activity`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(forbidden.status).toBe(403);

    // Full activity list
    const feedRes = await request(app)
      .get(`/api/groups/${groupId}/activity`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(feedRes.status).toBe(200);
    expect(feedRes.body.pagination.total).toBe(6);

    const types = (feedRes.body.activities as Array<{ type: string }>).map((a) => a.type);
    expect(types).toEqual([
      'SETTLEMENT_DELETED',
      'SETTLEMENT_CREATED',
      'EXPENSE_UPDATED',
      'EXPENSE_CREATED',
      'MEMBER_ADDED',
      'GROUP_CREATED',
    ]);

    // Paginated slice (limit=2, page=2)
    const page2 = await request(app)
      .get(`/api/groups/${groupId}/activity?page=2&limit=2`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(page2.status).toBe(200);
    expect(page2.body.activities).toHaveLength(2);
    expect(page2.body.pagination).toMatchObject({
      page: 2,
      limit: 2,
      total: 6,
      totalPages: 3,
      hasMore: true,
    });
  });
});
