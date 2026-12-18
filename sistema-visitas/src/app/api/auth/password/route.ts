import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { passwordRule } from '@/lib/schemas';
import { audit } from '@/lib/audit';
import { signSession, SESSION_COOKIE, cookieOptions } from '@/lib/session';

const schema = z.object({ current: z.string().min(1, 'Informe a senha atual.'), password: passwordRule });

export const POST = route(async (req) => {
  const u = await requireUser();
  const d = schema.parse(await body(req));
  const user = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
  if (!(await bcrypt.compare(d.current, user.passwordHash))) throw new ApiError(400, 'Senha atual incorreta.');
  const updated = await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(d.password, 12), tokenVersion: { increment: 1 } } });
  await audit(u, 'PASSWORD_CHANGE', 'User', u.id, null, clientIp(req));
  // Renova a sessão atual (as demais sessões são encerradas)
  const token = await signSession({ uid: u.id, cid: u.companyId, role: u.role, ver: updated.tokenVersion, name: u.name });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, cookieOptions());
  return res;
});
