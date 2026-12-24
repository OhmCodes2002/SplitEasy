import type { Request, Response } from 'express';
import {
  acceptGroupInvite,
  addMemberByEmail,
  archiveGroup,
  createGroup,
  createGroupInvite,
  getGroupDetail,
  listUserGroups,
  removeMember,
  updateGroup,
} from './groups.service.js';

export async function listGroupsHandler(req: Request, res: Response): Promise<void> {
  const groups = await listUserGroups(req.user!.id);
  res.json({ groups });
}

export async function createGroupHandler(req: Request, res: Response): Promise<void> {
  const group = await createGroup(req.user!.id, req.body);
  res.status(201).json({ group });
}

export async function getGroupHandler(req: Request, res: Response): Promise<void> {
  const group = await getGroupDetail(req.group!.id, req.user!.id);
  res.json({ group });
}

export async function updateGroupHandler(req: Request, res: Response): Promise<void> {
  const group = await updateGroup(req.group!.id, req.user!.id, req.body);
  res.json({ group });
}

export async function archiveGroupHandler(req: Request, res: Response): Promise<void> {
  await archiveGroup(req.group!.id, req.user!.id);
  res.status(204).send();
}

export async function addMemberHandler(req: Request, res: Response): Promise<void> {
  const member = await addMemberByEmail(req.group!.id, req.user!.id, req.body);
  res.status(201).json({ member });
}

export async function removeMemberHandler(req: Request, res: Response): Promise<void> {
  const targetUserId = Array.isArray(req.params.userId) ? req.params.userId[0] : req.params.userId;
  await removeMember(req.group!.id, req.user!.id, req.membership!.role, targetUserId ?? '');
  res.status(204).send();
}

export async function createInviteHandler(req: Request, res: Response): Promise<void> {
  const invite = await createGroupInvite(req.group!.id);
  res.status(201).json(invite);
}

export async function acceptInviteHandler(req: Request, res: Response): Promise<void> {
  const token = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
  const result = await acceptGroupInvite(token ?? '', req.user!.id);
  res.json(result);
}
