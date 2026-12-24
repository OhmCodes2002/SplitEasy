import { listActivityQuerySchema } from '@spliteasy/shared';
import type { Request, Response } from 'express';
import { listGroupActivities } from './activity.service.js';

export async function listGroupActivityHandler(req: Request, res: Response): Promise<void> {
  const query = listActivityQuerySchema.parse(req.query);
  const result = await listGroupActivities(req.group!.id, query);
  res.json(result);
}
