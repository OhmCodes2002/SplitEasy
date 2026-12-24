import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { deleteSettlementHandler } from './settlements.controller.js';

export const settlementsRouter = Router();

settlementsRouter.use(requireAuth);

settlementsRouter.delete('/:id', asyncHandler(deleteSettlementHandler));
