import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { passwordRule, userSchema } from '@/lib/schemas';
import { audit } from '@/lib/audit';

const userSelect = {
  id: true, name: true, email: true, role: true, active: true, lastLoginAt: true, createdAt: true,
  employee: { select: { id: true, phone: true, position: true, color: true, active: true } },
} as const;

export const GET = route(async () => {
  const u = await requireUser(['ADMIN']);
  return prisma.user.findMany({ where: { companyId: u.companyId }, select: userSelect, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
});

export const POST = route(async (req) => {
  const u = await requireUser(['ADMIN']);
  const d = userSchema.parse(await body(req));
  const password = passwordRule.safeParse(d.password ?? '');
  if (!password.success) throw new ApiError(400, password.error.issues[0].message, { fields: { password: password.error.issues[0].message } });
  if (await prisma.user.findUnique({ where: { email: d.email } })) throw new ApiError(409, 'Este e-mail já está em uso.');
  const created = await prisma.user.create({
    data: {
      companyId: u.companyId, name: d.name, email: d.email, role: d.role, active: d.active,
      passwordHash: await bcrypt.hash(password.data, 12),
      employee: d.isEmployee || d.role === 'EMPLOYEE'
        ? { create: { companyId: u.companyId, name: d.name, phone: d.phone, position: d.position, color: d.color, active: d.active } }
        : undefined,
    },
    select: userSelect,
  });
  await audit(u, 'CREATE', 'User', created.id, { email: d.email, role: d.role }, clientIp(req));
  return created;
});
