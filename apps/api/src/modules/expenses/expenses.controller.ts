import { listExpensesQuerySchema } from '@spliteasy/shared';
import type { Request, Response } from 'express';
import {
  createGroupExpense,
  deleteExpenseById,
  getExpenseById,
  listGroupExpenses,
  updateExpenseById,
} from './expenses.service.js';

function getIdParam(req: Request): string {
  const raw = req.params.id;
  return (Array.isArray(raw) ? raw[0] : raw) ?? '';
}

export async function listGroupExpensesHandler(req: Request, res: Response): Promise<void> {
  const query = listExpensesQuerySchema.parse(req.query);
  const result = await listGroupExpenses(req.group!.id, query);
  res.json(result);
}

export async function createGroupExpenseHandler(req: Request, res: Response): Promise<void> {
  const expense = await createGroupExpense(req.group!.id, req.user!.id, req.body);
  res.status(201).json({ expense });
}

export async function getExpenseHandler(req: Request, res: Response): Promise<void> {
  const expense = await getExpenseById(getIdParam(req), req.user!.id);
  res.json({ expense });
}

export async function updateExpenseHandler(req: Request, res: Response): Promise<void> {
  const expense = await updateExpenseById(getIdParam(req), req.user!.id, req.body);
  res.json({ expense });
}

export async function deleteExpenseHandler(req: Request, res: Response): Promise<void> {
  await deleteExpenseById(getIdParam(req), req.user!.id);
  res.status(204).send();
}
