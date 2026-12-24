import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';

const app = createApp();
const TEST_DOMAIN = '@settlements-test.spliteasy.local';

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

describe('Balances, debt simplification & settlements integration', () => {
  beforeEach(async () => {
    await cleanupTestDomain();
  });

  afterAll(async () => {
    await cleanupTestDomain();
    await prisma.$disconnect();
  });

  it('simplifies transitive debts, settles to zero, updates /api/me, and supports undo with auth checks', async () => {
    const alice = await registerTestUser('alice', 'Alice Owner');
    const bob = await registerTestUser('bob', 'Bob Middle');
    const charu = await registerTestUser('charu', 'Charu Debtor');
    const dev = await registerTestUser('dev', 'Dev Bystander');
    const outsider = await registerTestUser('outsider', 'Outsider');

    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Pondicherry Trip' });
    const groupId = groupRes.body.group.id as string;

    for (const member of [bob, charu, dev]) {
      await request(app)
        .post(`/api/groups/${groupId}/members`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ email: member.user.email });
    }

    // Outsider cannot read balances
    const outsiderBalances = await request(app)
      .get(`/api/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outsiderBalances.status).toBe(403);

    // Expense 1: Alice pays ₹1,000.00 (100000) strictly for Bob
    await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        description: 'Train ticket for Bob',
        amountMinor: 100000,
        paidBy: alice.user.id,
        splitType: 'EXACT',
        splits: [{ userId: bob.user.id, value: 100000 }],
        expenseDate: '2026-12-08',
      });

    // Expense 2: Bob pays ₹1,000.00 (100000) strictly for Charu
    await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        description: 'Hotel share for Charu',
        amountMinor: 100000,
        paidBy: bob.user.id,
        splitType: 'EXACT',
        splits: [{ userId: charu.user.id, value: 100000 }],
        expenseDate: '2026-12-09',
      });

    // Check /api/me for Alice (+100000 owed) and Charu (100000 owe)
    const aliceMeBefore = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(aliceMeBefore.body.summary).toEqual({
      totalOwedMinor: 100000,
      totalOweMinor: 0,
      netBalanceMinor: 100000,
    });

    const charuMeBefore = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${charu.token}`);
    expect(charuMeBefore.body.summary).toEqual({
      totalOwedMinor: 0,
      totalOweMinor: 100000,
      netBalanceMinor: -100000,
    });

    // GET /api/groups/:id/balances should simplify Alice<-Bob<-Charu into a single transfer: Charu -> Alice (100000)
    const balBefore = await request(app)
      .get(`/api/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(balBefore.status).toBe(200);
    expect(balBefore.body.suggestions).toHaveLength(1);
    expect(balBefore.body.suggestions[0]).toMatchObject({
      fromUser: { userId: charu.user.id },
      toUser: { userId: alice.user.id },
      amountMinor: 100000,
    });

    // Record the settlement Charu -> Alice
    const settleRes = await request(app)
      .post(`/api/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${charu.token}`)
      .send({
        fromUser: charu.user.id,
        toUser: alice.user.id,
        amountMinor: 100000,
        note: 'Paid via UPI',
      });
    expect(settleRes.status).toBe(201);
    const settlementId = settleRes.body.settlement.id as string;

    // Now everyone's net balance is 0 and suggestions is empty!
    const balAfter = await request(app)
      .get(`/api/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(balAfter.body.suggestions).toEqual([]);
    for (const b of balAfter.body.balances as Array<{ netBalanceMinor: number }>) {
      expect(b.netBalanceMinor).toBe(0);
    }

    // List settlements shows the recorded payment
    const listRes = await request(app)
      .get(`/api/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.settlements).toHaveLength(1);
    expect(listRes.body.settlements[0].note).toBe('Paid via UPI');

    // Dev (bystander member, neither payer/recipient nor owner) CANNOT undo Charu->Alice settlement
    const devUndo = await request(app)
      .delete(`/api/settlements/${settlementId}`)
      .set('Authorization', `Bearer ${dev.token}`);
    expect(devUndo.status).toBe(403);

    // Charu (payer) CAN undo the settlement, restoring the debt
    const charuUndo = await request(app)
      .delete(`/api/settlements/${settlementId}`)
      .set('Authorization', `Bearer ${charu.token}`);
    expect(charuUndo.status).toBe(204);

    const balRestored = await request(app)
      .get(`/api/groups/${groupId}/balances`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(balRestored.body.suggestions).toHaveLength(1);
    expect(balRestored.body.suggestions[0].amountMinor).toBe(100000);
  });

  it('rejects self-settlements and non-member participants with 400', async () => {
    const alice = await registerTestUser('alice2', 'Alice');
    const outsider = await registerTestUser('outsider2', 'Outsider');

    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Solo Group' });
    const groupId = groupRes.body.group.id as string;

    const selfSettle = await request(app)
      .post(`/api/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        fromUser: alice.user.id,
        toUser: alice.user.id,
        amountMinor: 500,
      });
    expect(selfSettle.status).toBe(400);
    expect(selfSettle.body.error.code).toBe('VALIDATION_ERROR');

    const nonMemberSettle = await request(app)
      .post(`/api/groups/${groupId}/settlements`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        fromUser: outsider.user.id,
        toUser: alice.user.id,
        amountMinor: 500,
      });
    expect(nonMemberSettle.status).toBe(400);
    expect(nonMemberSettle.body.error.code).toBe('INVALID_PARTICIPANT');
  });
});
