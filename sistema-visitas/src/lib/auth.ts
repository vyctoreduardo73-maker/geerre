// Autenticação no servidor: leitura da sessão e verificação de permissões
import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { SESSION_COOKIE, verifySession } from './session';
import type { Role } from '@prisma/client';

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  companyId: string;
  employeeId: string | null;
};

export class ApiError extends Error {
  constructor(public status: number, message: string, public extra?: unknown) {
    super(message);
  }
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const store = await cookies();
  const payload = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!payload) return null;
  const user = await prisma.user.findUnique({ where: { id: payload.uid }, include: { employee: { select: { id: true } } } });
  if (!user || !user.active || user.tokenVersion !== payload.ver || user.companyId !== payload.cid) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role, companyId: user.companyId, employeeId: user.employee?.id ?? null };
}

export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) throw new ApiError(401, 'Sessão expirada. Faça login novamente.');
  if (roles && !roles.includes(u.role)) throw new ApiError(403, 'Você não tem permissão para esta ação.');
  return u;
}

export const isStaff = (u: CurrentUser) => u.role === 'ADMIN' || u.role === 'MANAGER';
