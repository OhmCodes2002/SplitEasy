import type { ActivityListResponse } from '@spliteasy/shared';
import { apiClient } from './client';

export interface ListActivityParams {
  page?: number;
  limit?: number;
}

export async function listGroupActivityApi(
  groupId: string,
  params: ListActivityParams = {},
): Promise<ActivityListResponse> {
  const { data } = await apiClient.get<ActivityListResponse>(`/groups/${groupId}/activity`, {
    params,
  });
  return data;
}
