import { isValidTimezone } from '@/lib/format';
// Cadastro de nova empresa + administrador (multiempresa)
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp, rateLimit } from '@/lib/api';
import { ApiError } from '@/lib/auth';
import { passwordRule } from '@/lib/schemas';
import { signSession, SESSION_COOKIE, cookieOptions } from '@/lib/session';
import { audit } from '@/lib/audit';

const schema = z.object({
  companyName: z.string().trim().min(2, 'Informe o nome da empresa.').max(150),
  name: z.string().trim().min(2, 'Informe seu nome.').max(120),
  email: z.email('E-mail inválido.').transform((v) => v.trim().toLowerCase()),
  password: passwordRule,
});

export const POST = route(async (req) => {
  if (process.env.ALLOW_SIGNUP !== 'true') throw new ApiError(403, 'O cadastro de novas empresas está desativado.');
  rateLimit(`register:${clientIp(req) ?? 'local'}`, 5, 60 * 60_000);
  const raw = await body(req);
  const d = schema.parse(raw);
  if (await prisma.user.findUnique({ where: { email: d.email } })) throw new ApiError(409, 'Este e-mail já está em uso.');
  const passwordHash = await bcrypt.hash(d.password, 12);
  const user = await prisma.$transaction(async (tx) => {
    const tz = typeof raw?.timezone === 'string' && isValidTimezone(raw.timezone) ? raw.timezone : undefined;
    const company = await tx.company.create({ data: { name: d.companyName, ...(tz ? { timezone: tz } : {}) } });
    const user = await tx.user.create({ data: { companyId: company.id, name: d.name, email: d.email, passwordHash, role: 'ADMIN' } });
    await tx.employee.create({ data: { companyId: company.id, userId: user.id, name: d.name, position: 'Administrador' } });
    return user;
  });
  await audit({ id: user.id, name: user.name, companyId: user.companyId }, 'REGISTER', 'Company', user.companyId, null, clientIp(req));
  const token = await signSession({ uid: user.id, cid: user.companyId, role: user.role, ver: 0, name: user.name });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, cookieOptions());
  return res;
});

export const GET = route(async () => ({ enabled: process.env.ALLOW_SIGNUP === 'true' }));
