import type { MeResponse } from '@spliteasy/shared';
import { Router } from 'express';
import { computeGroupNetBalances } from '../../lib/balances.js';
import { prisma } from '../../lib/prisma.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { serializeUser } from '../auth/auth.service.js';

export const usersRouter = Router();

usersRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new AppError(401, 'USER_NOT_FOUND', 'Authenticated user no longer exists');
    }

    const memberships = await prisma.groupMember.findMany({
      where: {
        userId,
        group: { archivedAt: null },
      },
      select: { groupId: true },
    });

    const groupIds = memberships.map((m) => m.groupId);
    const balancesByGroup = await computeGroupNetBalances(groupIds);

    let totalOwedMinor = 0;
    let totalOweMinor = 0;

    for (const gid of groupIds) {
      const net = balancesByGroup.get(gid)?.get(userId) ?? 0;
      if (net > 0) {
        totalOwedMinor += net;
      } else if (net < 0) {
        totalOweMinor += Math.abs(net);
      }
    }

    const payload: MeResponse = {
      user: serializeUser(user),
      summary: {
        totalOwedMinor,
        totalOweMinor,
        netBalanceMinor: totalOwedMinor - totalOweMinor,
      },
    };

    res.json(payload);
  }),
);
