import { prisma } from '@/lib/prisma';
import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import type { Prisma } from '@prisma/client';

export const GET = route(async (req) => {
  const u = await requireUser(['ADMIN']);
  const sp = new URL(req.url).searchParams;
  const page = Math.max(1, Number(sp.get('page') ?? 1));
  const take = 50;
  const where: Prisma.AuditLogWhereInput = { companyId: u.companyId };
  if (sp.get('entity')) where.entity = sp.get('entity')!;
  if (sp.get('q')) where.OR = [{ userName: { contains: sp.get('q')!, mode: 'insensitive' } }, { action: { contains: sp.get('q')!, mode: 'insensitive' } }];
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * take, take }),
    prisma.auditLog.count({ where }),
  ]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / take)) };
});
