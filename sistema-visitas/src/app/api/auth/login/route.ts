import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp, rateLimit } from '@/lib/api';
import { ApiError } from '@/lib/auth';
import { signSession, SESSION_COOKIE, cookieOptions } from '@/lib/session';
import { audit } from '@/lib/audit';

const schema = z.object({ email: z.string().trim().toLowerCase(), password: z.string().min(1) });
// hash fictício para equalizar tempo de resposta quando o e-mail não existe
const DUMMY = bcrypt.hashSync('senha-ficticia-para-tempo-constante', 10);

export const POST = route(async (req) => {
  const ip = clientIp(req) ?? 'local';
  const { email, password } = schema.parse(await body(req));
  rateLimit(`login:${ip}`, 100, 10 * 60_000);
  rateLimit(`login:${email}`, 8, 10 * 60_000);
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY);
  if (!user || !ok) throw new ApiError(401, 'E-mail ou senha incorretos.');
  if (!user.active) throw new ApiError(403, 'Usuário desativado. Procure o administrador.');
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit({ id: user.id, name: user.name, companyId: user.companyId }, 'LOGIN', 'User', user.id, null, ip);
  const token = await signSession({ uid: user.id, cid: user.companyId, role: user.role, ver: user.tokenVersion, name: user.name });
  const res = NextResponse.json({ ok: true, role: user.role });
  res.cookies.set(SESSION_COOKIE, token, cookieOptions());
  return res;
});
