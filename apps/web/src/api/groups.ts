import type {
  AcceptInviteResponse,
  AddGroupMemberInput,
  CreateGroupInput,
  GroupDetail,
  GroupInviteResponse,
  GroupMemberDetail,
  GroupSummary,
  UpdateGroupInput,
} from '@spliteasy/shared';
import { apiClient } from './client';

export async function listGroupsApi(): Promise<GroupSummary[]> {
  const { data } = await apiClient.get<{ groups: GroupSummary[] }>('/groups');
  return data.groups;
}

export async function createGroupApi(input: CreateGroupInput): Promise<GroupDetail> {
  const { data } = await apiClient.post<{ group: GroupDetail }>('/groups', input);
  return data.group;
}

export async function getGroupApi(groupId: string): Promise<GroupDetail> {
  const { data } = await apiClient.get<{ group: GroupDetail }>(`/groups/${groupId}`);
  return data.group;
}

export async function updateGroupApi(
  groupId: string,
  input: UpdateGroupInput,
): Promise<GroupDetail> {
  const { data } = await apiClient.patch<{ group: GroupDetail }>(`/groups/${groupId}`, input);
  return data.group;
}

export async function archiveGroupApi(groupId: string): Promise<void> {
  await apiClient.delete(`/groups/${groupId}`);
}

export async function addGroupMemberApi(
  groupId: string,
  input: AddGroupMemberInput,
): Promise<GroupMemberDetail> {
  const { data } = await apiClient.post<{ member: GroupMemberDetail }>(
    `/groups/${groupId}/members`,
    input,
  );
  return data.member;
}

export async function removeGroupMemberApi(groupId: string, userId: string): Promise<void> {
  await apiClient.delete(`/groups/${groupId}/members/${userId}`);
}

export async function createGroupInviteApi(groupId: string): Promise<GroupInviteResponse> {
  const { data } = await apiClient.post<GroupInviteResponse>(`/groups/${groupId}/invites`);
  return data;
}

export async function acceptInviteApi(token: string): Promise<AcceptInviteResponse> {
  const { data } = await apiClient.post<AcceptInviteResponse>(
    `/invites/${encodeURIComponent(token)}/accept`,
  );
  return data;
}
