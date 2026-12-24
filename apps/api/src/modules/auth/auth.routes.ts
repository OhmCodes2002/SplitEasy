import { loginSchema, registerSchema } from '@spliteasy/shared';
import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import {
  loginHandler,
  logoutHandler,
  refreshHandler,
  registerHandler,
} from './auth.controller.js';

export const authRouter = Router();

authRouter.post(
  '/register',
  authRateLimiter,
  validateBody(registerSchema),
  asyncHandler(registerHandler),
);

authRouter.post(
  '/login',
  authRateLimiter,
  validateBody(loginSchema),
  asyncHandler(loginHandler),
);

authRouter.post('/refresh', asyncHandler(refreshHandler));

authRouter.post('/logout', asyncHandler(logoutHandler));
