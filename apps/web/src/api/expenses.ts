import type {
  CreateExpenseInput,
  ExpenseDetail,
  ExpenseListResponse,
  UpdateExpenseInput,
} from '@spliteasy/shared';
import { apiClient } from './client';

export interface ListExpensesParams {
  page?: number;
  limit?: number;
  category?: string;
  paidBy?: string;
  search?: string;
}

export async function listGroupExpensesApi(
  groupId: string,
  params: ListExpensesParams = {},
): Promise<ExpenseListResponse> {
  const { data } = await apiClient.get<ExpenseListResponse>(`/groups/${groupId}/expenses`, {
    params,
  });
  return data;
}

export async function createExpenseApi(
  groupId: string,
  input: CreateExpenseInput,
): Promise<ExpenseDetail> {
  const { data } = await apiClient.post<{ expense: ExpenseDetail }>(
    `/groups/${groupId}/expenses`,
    input,
  );
  return data.expense;
}

export async function getExpenseApi(expenseId: string): Promise<ExpenseDetail> {
  const { data } = await apiClient.get<{ expense: ExpenseDetail }>(`/expenses/${expenseId}`);
  return data.expense;
}

export async function updateExpenseApi(
  expenseId: string,
  input: UpdateExpenseInput,
): Promise<ExpenseDetail> {
  const { data } = await apiClient.patch<{ expense: ExpenseDetail }>(
    `/expenses/${expenseId}`,
    input,
  );
  return data.expense;
}

export async function deleteExpenseApi(expenseId: string): Promise<void> {
  await apiClient.delete(`/expenses/${expenseId}`);
}
