import { prisma } from './prisma';
import type { CurrentUser } from './auth';
import type { Prisma, VisitStatus } from '@prisma/client';

export async function audit(user: Pick<CurrentUser, 'id' | 'name' | 'companyId'>, action: string, entity: string, entityId?: string | null, details?: unknown, ip?: string | null) {
  await prisma.auditLog.create({
    data: { companyId: user.companyId, userId: user.id, userName: user.name, action, entity, entityId: entityId ?? null, details: (details ?? undefined) as Prisma.InputJsonValue, ip: ip ?? null },
  });
}

export async function addHistory(
  tx: Prisma.TransactionClient,
  user: Pick<CurrentUser, 'id' | 'name'>,
  appointmentId: string,
  action: string,
  opts: { from?: VisitStatus | null; to?: VisitStatus | null; details?: unknown } = {},
) {
  await tx.visitHistory.create({
    data: { appointmentId, userId: user.id, userName: user.name, action, fromStatus: opts.from ?? null, toStatus: opts.to ?? null, details: (opts.details ?? undefined) as Prisma.InputJsonValue },
  });
}
