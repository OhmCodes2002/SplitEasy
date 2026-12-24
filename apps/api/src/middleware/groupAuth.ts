import type { Group, GroupMember } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from './asyncHandler.js';
import { AppError } from './errorHandler.js';

const uuidSchema = z.string().uuid();

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      group?: Group;
      membership?: GroupMember;
    }
  }
}

export const requireGroupMember = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const groupId = req.params.id;
    const parsedId = uuidSchema.safeParse(groupId);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_GROUP_ID', 'Invalid group identifier');
    }

    const group = await prisma.group.findFirst({
      where: {
        id: parsedId.data,
        archivedAt: null,
      },
    });
    if (!group) {
      throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
    }

    const membership = await prisma.groupMember.findUnique({
      where: {
        groupId_userId: {
          groupId: group.id,
          userId: req.user!.id,
        },
      },
    });
    if (!membership) {
      throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
    }

    req.group = group;
    req.membership = membership;
    next();
  },
);

export function requireGroupOwner(req: Request, _res: Response, next: NextFunction): void {
  if (!req.membership || req.membership.role !== 'OWNER') {
    next(new AppError(403, 'OWNER_REQUIRED', 'Only a group owner can perform this action'));
    return;
  }
  next();
}
