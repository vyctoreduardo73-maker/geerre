import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { clientSchema } from '@/lib/schemas';
import { audit } from '@/lib/audit';
import { onlyDigits } from '@/lib/validators';
import type { Prisma } from '@prisma/client';

const STAFF = ['ADMIN', 'MANAGER'] as const;

export const GET = route(async (req) => {
  const u = await requireUser([...STAFF]);
  const sp = new URL(req.url).searchParams;
  const q = (sp.get('q') ?? '').trim();
  const page = Math.max(1, Number(sp.get('page') ?? 1));
  const take = Math.min(200, Math.max(1, Number(sp.get('limit') ?? 20)));
  const where: Prisma.ClientWhereInput = { companyId: u.companyId };
  if (q) {
    const digits = onlyDigits(q);
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { contactName: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
      ...(digits.length >= 3 ? [{ document: { contains: digits } }, { phone: { contains: digits } }, { whatsapp: { contains: digits } }] : []),
    ];
  }
  const [items, total] = await Promise.all([
    prisma.client.findMany({ where, orderBy: { name: 'asc' }, skip: (page - 1) * take, take, include: { _count: { select: { appointments: true } } } }),
    prisma.client.count({ where }),
  ]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / take)) };
});

export const POST = route(async (req) => {
  const u = await requireUser([...STAFF]);
  const data = clientSchema.parse(await body(req));
  const c = await prisma.client.create({ data: { ...data, companyId: u.companyId } });
  await audit(u, 'CREATE', 'Client', c.id, { name: c.name }, clientIp(req));
  return c;
});
