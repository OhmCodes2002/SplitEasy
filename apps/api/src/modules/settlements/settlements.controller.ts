import type { Request, Response } from 'express';
import {
  createGroupSettlement,
  deleteSettlementById,
  getGroupBalances,
  listGroupSettlements,
} from './settlements.service.js';

function getIdParam(req: Request): string {
  const raw = req.params.id;
  return (Array.isArray(raw) ? raw[0] : raw) ?? '';
}

export async function getGroupBalancesHandler(req: Request, res: Response): Promise<void> {
  const result = await getGroupBalances(req.group!.id);
  res.json(result);
}

export async function listGroupSettlementsHandler(req: Request, res: Response): Promise<void> {
  const result = await listGroupSettlements(req.group!.id);
  res.json(result);
}

export async function createGroupSettlementHandler(req: Request, res: Response): Promise<void> {
  const settlement = await createGroupSettlement(req.group!.id, req.user!.id, req.body);
  res.status(201).json({ settlement });
}

export async function deleteSettlementHandler(req: Request, res: Response): Promise<void> {
  await deleteSettlementById(getIdParam(req), req.user!.id);
  res.status(204).send();
}
