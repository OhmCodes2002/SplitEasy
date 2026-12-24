import crypto from 'node:crypto';
import type { User } from '@prisma/client';
import type { AuthUser, LoginInput, RegisterInput } from '@spliteasy/shared';
import bcrypt from 'bcrypt';
import { env } from '../../config/env.js';
import { generateRefreshToken, hashToken, signAccessToken } from '../../lib/jwt.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';

const BCRYPT_ROUNDS = 12;

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export function serializeUser(user: Pick<User, 'id' | 'email' | 'name' | 'createdAt'>): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  };
}

function getRefreshExpiryDate(): Date {
  const ms = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
  return new Date(Date.now() + ms);
}

export async function registerUser(input: RegisterInput): Promise<AuthSessionResult> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
  });
  if (existing) {
    throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const rawRefreshToken = generateRefreshToken();
  const tokenHash = hashToken(rawRefreshToken);
  const familyId = crypto.randomUUID();
  const expiresAt = getRefreshExpiryDate();

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email: input.email,
        name: input.name,
        passwordHash,
      },
    });

    await tx.refreshToken.create({
      data: {
        userId: created.id,
        tokenHash,
        familyId,
        expiresAt,
      },
    });

    return created;
  });

  const accessToken = signAccessToken({ sub: user.id, email: user.email });
  return {
    accessToken,
    refreshToken: rawRefreshToken,
    user: serializeUser(user),
  };
}

export async function loginUser(input: LoginInput): Promise<AuthSessionResult> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });
  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const rawRefreshToken = generateRefreshToken();
  const tokenHash = hashToken(rawRefreshToken);
  const familyId = crypto.randomUUID();
  const expiresAt = getRefreshExpiryDate();

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      familyId,
      expiresAt,
    },
  });

  const accessToken = signAccessToken({ sub: user.id, email: user.email });
  return {
    accessToken,
    refreshToken: rawRefreshToken,
    user: serializeUser(user),
  };
}

export async function refreshSession(rawRefreshToken?: string): Promise<AuthSessionResult> {
  if (!rawRefreshToken) {
    throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token cookie is missing');
  }

  const incomingHash = hashToken(rawRefreshToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: incomingHash },
    include: { user: true },
  });

  if (!stored) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
  }

  // Reuse detection: if an already-revoked token is presented again, revoke the entire family
  if (stored.revokedAt !== null) {
    await prisma.refreshToken.updateMany({
      where: {
        familyId: stored.familyId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
    throw new AppError(
      401,
      'REFRESH_TOKEN_REUSED',
      'Refresh token reuse detected; session revoked. Please sign in again.',
    );
  }

  if (stored.expiresAt <= new Date()) {
    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token has expired');
  }

  const nextRawRefreshToken = generateRefreshToken();
  const nextHash = hashToken(nextRawRefreshToken);
  const nextExpiresAt = getRefreshExpiryDate();

  await prisma.$transaction([
    prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    }),
    prisma.refreshToken.create({
      data: {
        userId: stored.userId,
        tokenHash: nextHash,
        familyId: stored.familyId,
        expiresAt: nextExpiresAt,
      },
    }),
  ]);

  const accessToken = signAccessToken({ sub: stored.user.id, email: stored.user.email });
  return {
    accessToken,
    refreshToken: nextRawRefreshToken,
    user: serializeUser(stored.user),
  };
}

export async function logoutSession(rawRefreshToken?: string): Promise<void> {
  if (!rawRefreshToken) {
    return;
  }
  const incomingHash = hashToken(rawRefreshToken);
  await prisma.refreshToken.updateMany({
    where: {
      tokenHash: incomingHash,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}
