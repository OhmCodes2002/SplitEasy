import {
  addGroupMemberSchema,
  createExpenseSchema,
  createGroupSchema,
  createSettlementSchema,
  updateGroupSchema,
} from '@spliteasy/shared';
import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireGroupMember, requireGroupOwner } from '../../middleware/groupAuth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  createGroupExpenseHandler,
  listGroupExpensesHandler,
} from '../expenses/expenses.controller.js';
import {
  createGroupSettlementHandler,
  getGroupBalancesHandler,
  listGroupSettlementsHandler,
} from '../settlements/settlements.controller.js';
import { listGroupActivityHandler } from '../activity/activity.controller.js';
import {
  acceptInviteHandler,
  addMemberHandler,
  archiveGroupHandler,
  createGroupHandler,
  createInviteHandler,
  getGroupHandler,
  listGroupsHandler,
  removeMemberHandler,
  updateGroupHandler,
} from './groups.controller.js';

export const groupsRouter = Router();

groupsRouter.use(requireAuth);

groupsRouter.get('/', asyncHandler(listGroupsHandler));
groupsRouter.post('/', validateBody(createGroupSchema), asyncHandler(createGroupHandler));

groupsRouter.get('/:id', requireGroupMember, asyncHandler(getGroupHandler));
groupsRouter.patch(
  '/:id',
  requireGroupMember,
  requireGroupOwner,
  validateBody(updateGroupSchema),
  asyncHandler(updateGroupHandler),
);
groupsRouter.delete(
  '/:id',
  requireGroupMember,
  requireGroupOwner,
  asyncHandler(archiveGroupHandler),
);

groupsRouter.post(
  '/:id/members',
  requireGroupMember,
  validateBody(addGroupMemberSchema),
  asyncHandler(addMemberHandler),
);
groupsRouter.delete('/:id/members/:userId', requireGroupMember, asyncHandler(removeMemberHandler));

groupsRouter.post('/:id/invites', requireGroupMember, asyncHandler(createInviteHandler));

groupsRouter.get('/:id/expenses', requireGroupMember, asyncHandler(listGroupExpensesHandler));
groupsRouter.post(
  '/:id/expenses',
  requireGroupMember,
  validateBody(createExpenseSchema),
  asyncHandler(createGroupExpenseHandler),
);

groupsRouter.get('/:id/balances', requireGroupMember, asyncHandler(getGroupBalancesHandler));
groupsRouter.get('/:id/settlements', requireGroupMember, asyncHandler(listGroupSettlementsHandler));
groupsRouter.post(
  '/:id/settlements',
  requireGroupMember,
  validateBody(createSettlementSchema),
  asyncHandler(createGroupSettlementHandler),
);

groupsRouter.get('/:id/activity', requireGroupMember, asyncHandler(listGroupActivityHandler));

export const invitesRouter = Router();

invitesRouter.post('/:token/accept', requireAuth, asyncHandler(acceptInviteHandler));
