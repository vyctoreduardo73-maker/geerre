import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { passwordRule, userSchema } from '@/lib/schemas';
import { audit } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };
const select = {
  id: true, name: true, email: true, role: true, active: true, lastLoginAt: true, createdAt: true,
  employee: { select: { id: true, phone: true, position: true, color: true, active: true } },
} as const;

export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await requireUser(['ADMIN']);
  const { id } = await params;
  const d = userSchema.parse(await body(req));
  const target = await prisma.user.findFirst({ where: { id, companyId: u.companyId }, include: { employee: true } });
  if (!target) throw new ApiError(404, 'Usuário não encontrado.');
  if (id === u.id && (d.role !== 'ADMIN' || !d.active)) throw new ApiError(400, 'Você não pode remover seu próprio acesso de administrador.');
  const dup = await prisma.user.findUnique({ where: { email: d.email } });
  if (dup && dup.id !== id) throw new ApiError(409, 'Este e-mail já está em uso.');

  let passwordHash: string | undefined;
  if (d.password) {
    const p = passwordRule.safeParse(d.password);
    if (!p.success) throw new ApiError(400, p.error.issues[0].message, { fields: { password: p.error.issues[0].message } });
    passwordHash = await bcrypt.hash(p.data, 12);
  }
  const invalidate = !!passwordHash || target.role !== d.role || (target.active && !d.active);
  const wantsEmployee = d.isEmployee || d.role === 'EMPLOYEE';

  const updated = await prisma.$transaction(async (tx) => {
    if (wantsEmployee) {
      const data = { name: d.name, phone: d.phone, position: d.position, color: d.color, active: d.active };
      if (target.employee) await tx.employee.update({ where: { id: target.employee.id }, data });
      else await tx.employee.create({ data: { ...data, companyId: u.companyId, userId: id } });
    } else if (target.employee) {
      // Mantém o histórico: apenas desativa o perfil de funcionário
      await tx.employee.update({ where: { id: target.employee.id }, data: { active: false } });
    }
    return tx.user.update({
      where: { id },
      data: { name: d.name, email: d.email, role: d.role, active: d.active, ...(passwordHash ? { passwordHash } : {}), ...(invalidate ? { tokenVersion: { increment: 1 } } : {}) },
      select,
    });
  });
  await audit(u, 'UPDATE', 'User', id, { email: d.email, role: d.role, active: d.active, passwordChanged: !!passwordHash }, clientIp(req));
  return updated;
});

// Exclusão lógica: o usuário é desativado para preservar o histórico
export const DELETE = route<Ctx>(async (req, { params }) => {
  const u = await requireUser(['ADMIN']);
  const { id } = await params;
  if (id === u.id) throw new ApiError(400, 'Você não pode desativar o próprio usuário.');
  const target = await prisma.user.findFirst({ where: { id, companyId: u.companyId }, include: { employee: true } });
  if (!target) throw new ApiError(404, 'Usuário não encontrado.');
  await prisma.$transaction([
    prisma.user.update({ where: { id }, data: { active: false, tokenVersion: { increment: 1 } } }),
    ...(target.employee ? [prisma.employee.update({ where: { id: target.employee.id }, data: { active: false } })] : []),
  ]);
  await audit(u, 'DEACTIVATE', 'User', id, { email: target.email }, clientIp(req));
  return { ok: true };
});
