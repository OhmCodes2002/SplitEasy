import { updateExpenseSchema } from '@spliteasy/shared';
import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  deleteExpenseHandler,
  getExpenseHandler,
  updateExpenseHandler,
} from './expenses.controller.js';

export const expensesRouter = Router();

expensesRouter.use(requireAuth);

expensesRouter.get('/:id', asyncHandler(getExpenseHandler));
expensesRouter.patch(
  '/:id',
  validateBody(updateExpenseSchema),
  asyncHandler(updateExpenseHandler),
);
expensesRouter.delete('/:id', asyncHandler(deleteExpenseHandler));
