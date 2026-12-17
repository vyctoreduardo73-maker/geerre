import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body } from '@/lib/api';
import { requireUser } from '@/lib/auth';

export const GET = route(async (req) => {
  const u = await requireUser();
  const sp = new URL(req.url).searchParams;
  const unreadOnly = sp.get('unread') === '1';
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: u.id, ...(unreadOnly ? { readAt: null } : {}) }, orderBy: { createdAt: 'desc' }, take: Math.min(200, Number(sp.get('limit') ?? 50)) }),
    prisma.notification.count({ where: { userId: u.id, readAt: null } }),
  ]);
  return { items, unread };
});

const schema = z.object({ ids: z.array(z.string()).optional(), all: z.boolean().optional() });
export const POST = route(async (req) => {
  const u = await requireUser();
  const d = schema.parse(await body(req));
  await prisma.notification.updateMany({ where: { userId: u.id, readAt: null, ...(d.all ? {} : { id: { in: d.ids ?? [] } }) }, data: { readAt: new Date() } });
  return { ok: true };
});
