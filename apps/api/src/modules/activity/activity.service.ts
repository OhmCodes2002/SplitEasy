import type { ActivityListResponse, ListActivityQuery } from '@spliteasy/shared';
import { prisma } from '../../lib/prisma.js';

export async function listGroupActivities(
  groupId: string,
  query: ListActivityQuery,
): Promise<ActivityListResponse> {
  const skip = (query.page - 1) * query.limit;

  const [total, rows] = await Promise.all([
    prisma.activity.count({
      where: { groupId },
    }),
    prisma.activity.findMany({
      where: { groupId },
      include: {
        group: {
          select: { currency: true },
        },
        actor: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: query.limit,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    activities: rows.map((row) => ({
      id: row.id,
      groupId: row.groupId,
      currency: row.group.currency,
      actor: {
        userId: row.actor.id,
        name: row.actor.name,
        email: row.actor.email,
      },
      type: row.type,
      payload:
        typeof row.payload === 'object' && row.payload !== null && !Array.isArray(row.payload)
          ? (row.payload as Record<string, unknown>)
          : {},
      createdAt: row.createdAt.toISOString(),
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasMore: query.page < totalPages,
    },
  };
}
