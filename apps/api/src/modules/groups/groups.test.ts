import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashToken } from '../../lib/jwt.js';
import { prisma } from '../../lib/prisma.js';

const app = createApp();
const TEST_DOMAIN = '@groups-test.spliteasy.local';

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

describe('Groups, members & invites integration', () => {
  beforeEach(async () => {
    // Delete groups created by test users first so FK references on expenses/activities clean up cleanly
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
  });

  afterAll(async () => {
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
    await prisma.$disconnect();
  });

  it('creates a group with creator as OWNER, lists groups, and blocks non-members with 403', async () => {
    const alice = await registerTestUser('alice', 'Alice Owner');
    const outsider = await registerTestUser('outsider', 'Outsider User');

    const createRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Goa Villa 2026' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.group).toMatchObject({
      name: 'Goa Villa 2026',
      currency: 'INR',
      myRole: 'OWNER',
      myNetBalanceMinor: 0,
    });
    expect(createRes.body.group.members).toHaveLength(1);
    const groupId = createRes.body.group.id as string;

    const listRes = await request(app)
      .get('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.groups).toHaveLength(1);
    expect(listRes.body.groups[0]).toMatchObject({
      id: groupId,
      name: 'Goa Villa 2026',
      role: 'OWNER',
      memberCount: 1,
    });

    const forbiddenGet = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(forbiddenGet.status).toBe(403);
    expect(forbiddenGet.body.error.code).toBe('FORBIDDEN');
  });

  it('adds members by email, enforces owner-only rename/archive, and handles unknown/duplicate emails', async () => {
    const alice = await registerTestUser('alice2', 'Alice');
    const bob = await registerTestUser('bob2', 'Bob');

    const createRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Flat 4B', currency: 'usd' });
    const groupId = createRes.body.group.id as string;
    expect(createRes.body.group.currency).toBe('USD');

    const missingUser = await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: `nobody${TEST_DOMAIN}` });
    expect(missingUser.status).toBe(404);
    expect(missingUser.body.error.code).toBe('USER_NOT_FOUND');

    const addBob = await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: bob.user.email.toUpperCase() });
    expect(addBob.status).toBe(201);
    expect(addBob.body.member).toMatchObject({
      userId: bob.user.id,
      role: 'MEMBER',
      netBalanceMinor: 0,
    });

    const dupBob = await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: bob.user.email });
    expect(dupBob.status).toBe(409);

    // Non-owner cannot rename or archive
    const bobRename = await request(app)
      .patch(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ name: 'Hacked Name' });
    expect(bobRename.status).toBe(403);
    expect(bobRename.body.error.code).toBe('OWNER_REQUIRED');

    // Owner can rename and archive
    const aliceRename = await request(app)
      .patch(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Flat 4B Updated' });
    expect(aliceRename.status).toBe(200);
    expect(aliceRename.body.group.name).toBe('Flat 4B Updated');

    const archiveRes = await request(app)
      .delete(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(archiveRes.status).toBe(204);

    const afterArchive = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(afterArchive.status).toBe(404);
  });

  it('generates and accepts invite links, handles idempotent re-join, and rejects expired invites', async () => {
    const alice = await registerTestUser('alice3', 'Alice');
    const charu = await registerTestUser('charu3', 'Charu');

    const createRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Manali Trek' });
    const groupId = createRes.body.group.id as string;

    const inviteRes = await request(app)
      .post(`/api/groups/${groupId}/invites`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(inviteRes.status).toBe(201);
    const inviteToken = inviteRes.body.token as string;
    expect(inviteToken.length).toBeGreaterThan(16);

    const acceptRes = await request(app)
      .post(`/api/invites/${inviteToken}/accept`)
      .set('Authorization', `Bearer ${charu.token}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body).toEqual({
      groupId,
      groupName: 'Manali Trek',
      alreadyMember: false,
    });

    const repeatRes = await request(app)
      .post(`/api/invites/${inviteToken}/accept`)
      .set('Authorization', `Bearer ${charu.token}`);
    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.alreadyMember).toBe(true);

    // Expire the invite in DB and ensure another user gets 410
    const dev = await registerTestUser('dev3', 'Dev');
    await prisma.groupInvite.update({
      where: { tokenHash: hashToken(inviteToken) },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const expiredRes = await request(app)
      .post(`/api/invites/${inviteToken}/accept`)
      .set('Authorization', `Bearer ${dev.token}`);
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.body.error.code).toBe('INVITE_EXPIRED');
  });

  it('prevents removing a member with a non-zero balance until settled, and protects sole owner', async () => {
    const alice = await registerTestUser('alice4', 'Alice');
    const bob = await registerTestUser('bob4', 'Bob');

    const createRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Dinner Club' });
    const groupId = createRes.body.group.id as string;

    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: bob.user.email });

    // Sole owner cannot remove themselves
    const removeSoleOwner = await request(app)
      .delete(`/api/groups/${groupId}/members/${alice.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(removeSoleOwner.status).toBe(400);
    expect(removeSoleOwner.body.error.code).toBe('CANNOT_REMOVE_LAST_OWNER');

    // Create an expense where Alice paid 1000 minor units split 500/500 with Bob
    await prisma.expense.create({
      data: {
        groupId,
        paidBy: alice.user.id,
        createdBy: alice.user.id,
        description: 'Pizza',
        amountMinor: 1000n,
        splitType: 'EQUAL',
        expenseDate: new Date('2026-12-10'),
        splits: {
          create: [
            { userId: alice.user.id, owedMinor: 500n },
            { userId: bob.user.id, owedMinor: 500n },
          ],
        },
      },
    });

    // Bob owes 500 (-500), so removing Bob fails with 409 NON_ZERO_BALANCE
    const blockedRemove = await request(app)
      .delete(`/api/groups/${groupId}/members/${bob.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(blockedRemove.status).toBe(409);
    expect(blockedRemove.body.error.code).toBe('NON_ZERO_BALANCE');

    // Settle Bob -> Alice for 500 minor units
    await prisma.settlement.create({
      data: {
        groupId,
        fromUser: bob.user.id,
        toUser: alice.user.id,
        amountMinor: 500n,
      },
    });

    // Now Bob's balance is 0, removal succeeds
    const okRemove = await request(app)
      .delete(`/api/groups/${groupId}/members/${bob.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(okRemove.status).toBe(204);
  });
});
