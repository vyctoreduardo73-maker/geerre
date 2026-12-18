// Disponibilidade dos funcionários em um período
import { prisma } from '@/lib/prisma';
import { route } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { BLOCKING_STATUSES } from '@/lib/constants';
import type { VisitStatus } from '@prisma/client';

export const GET = route(async (req) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  const sp = new URL(req.url).searchParams;
  const dayStart = new Date(sp.get('dayStart') ?? '');
  const dayEnd = new Date(sp.get('dayEnd') ?? '');
  if (isNaN(+dayStart) || isNaN(+dayEnd)) throw new ApiError(400, 'Período inválido.');
  const start = sp.get('start') ? new Date(sp.get('start')!) : null;
  const end = sp.get('end') ? new Date(sp.get('end')!) : null;
  const ignore = sp.get('ignore') || undefined;

  const [employees, appts] = await Promise.all([
    prisma.employee.findMany({ where: { companyId: u.companyId, active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, color: true } }),
    prisma.appointment.findMany({
      where: { companyId: u.companyId, id: ignore ? { not: ignore } : undefined, status: { in: BLOCKING_STATUSES as VisitStatus[] }, startAt: { lt: dayEnd }, endAt: { gt: dayStart } },
      select: { id: true, code: true, employeeId: true, startAt: true, endAt: true, status: true, client: { select: { name: true } } },
      orderBy: { startAt: 'asc' },
    }),
  ]);
  return employees.map((e) => {
    const busy = appts.filter((a) => a.employeeId === e.id);
    const free = start && end ? !busy.some((a) => a.startAt < end && a.endAt > start) : null;
    return { ...e, free, busy: busy.map((b) => ({ id: b.id, code: b.code, startAt: b.startAt, endAt: b.endAt, client: b.client.name, status: b.status })) };
  });
});
