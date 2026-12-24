import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { REFRESH_COOKIE_NAME } from './auth.controller.js';

const app = createApp();
const TEST_EMAIL_DOMAIN = '@auth-test.spliteasy.local';

function extractRefreshCookie(setCookieHeader: string | string[] | undefined): string | undefined {
  if (!setCookieHeader) return undefined;
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const match = list.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
  return match?.split(';')[0];
}

describe('Auth & /api/me integration', () => {
  beforeEach(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: TEST_EMAIL_DOMAIN } },
    });
    await prisma.$disconnect();
  });

  it('registers a user, returns accessToken + httpOnly cookie, and blocks duplicate email', async () => {
    const email = `alice${TEST_EMAIL_DOMAIN}`;
    const res = await request(app).post('/api/auth/register').send({
      name: 'Alice Verma',
      email,
      password: 'password123',
    });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({
      name: 'Alice Verma',
      email,
    });
    expect(res.body.user.passwordHash).toBeUndefined();

    const setCookie = res.headers['set-cookie'];
    const rawCookieList = Array.isArray(setCookie) ? setCookie : [setCookie];
    expect(rawCookieList.some((c) => c?.includes(`${REFRESH_COOKIE_NAME}=`) && c.includes('HttpOnly'))).toBe(
      true,
    );

    const dup = await request(app).post('/api/auth/register').send({
      name: 'Alice Duplicate',
      email,
      password: 'password123',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('logs in with valid credentials and rejects wrong password', async () => {
    const email = `bob${TEST_EMAIL_DOMAIN}`;
    await request(app).post('/api/auth/register').send({
      name: 'Bob Rao',
      email,
      password: 'correct-horse-battery',
    });

    const bad = await request(app).post('/api/auth/login').send({
      email,
      password: 'wrong-password',
    });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');

    const ok = await request(app).post('/api/auth/login').send({
      email: email.toUpperCase(),
      password: 'correct-horse-battery',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toEqual(expect.any(String));
    expect(ok.body.user.email).toBe(email);
  });

  it('protects GET /api/me and returns user + balance summary when authorized', async () => {
    const unauth = await request(app).get('/api/me');
    expect(unauth.status).toBe(401);

    const invalid = await request(app)
      .get('/api/me')
      .set('Authorization', 'Bearer not-a-valid-jwt');
    expect(invalid.status).toBe(401);

    const reg = await request(app).post('/api/auth/register').send({
      name: 'Charu Nair',
      email: `charu${TEST_EMAIL_DOMAIN}`,
      password: 'password123',
    });

    const me = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);

    expect(me.status).toBe(200);
    expect(me.body).toEqual({
      user: reg.body.user,
      summary: {
        totalOwedMinor: 0,
        totalOweMinor: 0,
        netBalanceMinor: 0,
      },
    });
  });

  it('rotates refresh tokens and revokes entire token family on reuse detection', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Dev Patel',
      email: `dev${TEST_EMAIL_DOMAIN}`,
      password: 'password123',
    });

    const firstCookie = extractRefreshCookie(reg.headers['set-cookie']);
    expect(firstCookie).toBeDefined();

    // Legitimate rotation: firstCookie -> secondCookie
    const rotated = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [firstCookie!]);

    expect(rotated.status).toBe(200);
    expect(rotated.body.accessToken).toEqual(expect.any(String));
    const secondCookie = extractRefreshCookie(rotated.headers['set-cookie']);
    expect(secondCookie).toBeDefined();
    expect(secondCookie).not.toBe(firstCookie);

    // Attacker or stale replay reuses firstCookie -> triggers family revocation
    const replay = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [firstCookie!]);

    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Even secondCookie in the same family must now be revoked
    const afterRevoke = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [secondCookie!]);

    expect(afterRevoke.status).toBe(401);
  });

  it('revokes refresh token on logout', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Esha Singh',
      email: `esha${TEST_EMAIL_DOMAIN}`,
      password: 'password123',
    });

    const cookie = extractRefreshCookie(reg.headers['set-cookie'])!;

    const out = await request(app).post('/api/auth/logout').set('Cookie', [cookie]);
    expect(out.status).toBe(204);

    const refreshAfterLogout = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [cookie]);
    expect(refreshAfterLogout.status).toBe(401);
  });
});
