// Tokens de redefinição de senha: o valor só existe no link; no banco fica apenas o hash.
import crypto from 'crypto';
import { prisma } from './prisma';

export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export async function createResetToken(userId: string, hours = 1) {
  const token = crypto.randomBytes(32).toString('base64url');
  await prisma.$transaction([
    // invalida links anteriores ainda não usados
    prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.passwordResetToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + hours * 3600_000) } }),
  ]);
  return token;
}

export function appUrl(req: Request) {
  return (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, '');
}
