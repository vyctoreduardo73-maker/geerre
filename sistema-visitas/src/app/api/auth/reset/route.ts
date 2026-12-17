// Define a nova senha a partir de um link de redefinição válido
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp, rateLimit } from '@/lib/api';
import { ApiError } from '@/lib/auth';
import { passwordRule } from '@/lib/schemas';
import { hashToken } from '@/lib/reset';
import { audit } from '@/lib/audit';

const schema = z.object({ token: z.string().min(20).max(200), password: passwordRule });

async function findValid(token: string) {
  const t = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!t || t.usedAt || t.expiresAt < new Date() || !t.user.active) throw new ApiError(400, 'Link inválido ou expirado. Solicite uma nova redefinição de senha.');
  return t;
}

// Verifica o link antes de mostrar o formulário
export const GET = route(async (req) => {
  rateLimit(`reset:${clientIp(req) ?? 'local'}`, 30, 10 * 60_000);
  const t = await findValid(new URL(req.url).searchParams.get('token') ?? '');
  return { ok: true, name: t.user.name, email: t.user.email };
});

export const POST = route(async (req) => {
  const ip = clientIp(req) ?? 'local';
  rateLimit(`reset:${ip}`, 30, 10 * 60_000);
  const d = schema.parse(await body(req));
  const t = await findValid(d.token);
  await prisma.$transaction([
    prisma.user.update({ where: { id: t.userId }, data: { passwordHash: await bcrypt.hash(d.password, 12), tokenVersion: { increment: 1 } } }),
    prisma.passwordResetToken.update({ where: { id: t.id }, data: { usedAt: new Date() } }),
  ]);
  await audit({ id: t.user.id, name: t.user.name, companyId: t.user.companyId }, 'PASSWORD_RESET', 'User', t.userId, null, ip);
  return { ok: true };
});
