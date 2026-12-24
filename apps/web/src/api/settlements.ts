import type {
  CreateSettlementInput,
  GroupBalancesResponse,
  SettlementDetail,
  SettlementListResponse,
} from '@spliteasy/shared';
import { apiClient } from './client';

export async function getGroupBalancesApi(groupId: string): Promise<GroupBalancesResponse> {
  const { data } = await apiClient.get<GroupBalancesResponse>(`/groups/${groupId}/balances`);
  return data;
}

export async function listGroupSettlementsApi(groupId: string): Promise<SettlementListResponse> {
  const { data } = await apiClient.get<SettlementListResponse>(`/groups/${groupId}/settlements`);
  return data;
}

export async function createSettlementApi(
  groupId: string,
  input: CreateSettlementInput,
): Promise<SettlementDetail> {
  const { data } = await apiClient.post<{ settlement: SettlementDetail }>(
    `/groups/${groupId}/settlements`,
    input,
  );
  return data.settlement;
}

export async function deleteSettlementApi(settlementId: string): Promise<void> {
  await apiClient.delete(`/settlements/${settlementId}`);
}
