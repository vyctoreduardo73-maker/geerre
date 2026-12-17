import { prisma } from '@/lib/prisma';
import { route } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { buildFilter } from '@/lib/appointments';
import { displayStatus } from '@/lib/constants';
import type { Prisma } from '@prisma/client';

const TYPES = ['completed', 'pending', 'canceled', 'not_done', 'productivity', 'client_history', 'period', 'completion_rate'] as const;

export const GET = route(async (req) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  const sp = new URL(req.url).searchParams;
  const type = TYPES.find((t) => t === sp.get('report')) ?? 'period';
  const where: Prisma.AppointmentWhereInput = { companyId: u.companyId, ...buildFilter(sp) };
  const extra: Prisma.AppointmentWhereInput = {};
  if (type === 'completed') extra.status = 'COMPLETED';
  if (type === 'pending') extra.status = { in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED', 'EN_ROUTE', 'IN_PROGRESS'] };
  if (type === 'canceled') extra.status = 'CANCELED';
  if (type === 'not_done') extra.status = 'NOT_DONE';
  if (type === 'client_history' && !sp.get('clientId')) throw new ApiError(400, 'Selecione um cliente para o histórico.');

  const rows = await prisma.appointment.findMany({
    where: { AND: [where, extra] },
    include: {
      client: { select: { id: true, name: true, city: true } },
      employee: { select: { id: true, name: true } },
      execution: { select: { startedAt: true, finishedAt: true, result: true, needsReturn: true, report: true, notDoneReason: true } },
    },
    orderBy: { startAt: 'asc' },
    take: 5000,
  });
  const now = new Date();
  const list = rows.map((r) => ({
    id: r.id, code: r.code, startAt: r.startAt, endAt: r.endAt, client: r.client.name, city: r.client.city, employee: r.employee.name, employeeId: r.employee.id,
    type: r.type, subject: r.subject, priority: r.priority, status: r.status, displayStatus: displayStatus(r.status, r.startAt, now),
    startedAt: r.execution?.startedAt ?? null, finishedAt: r.execution?.finishedAt ?? null, result: r.execution?.result ?? null,
    needsReturn: r.execution?.needsReturn ?? false, report: r.execution?.report ?? null, notDoneReason: r.execution?.notDoneReason ?? null,
    durationMin: r.execution?.startedAt && r.execution?.finishedAt ? Math.round((+r.execution.finishedAt - +r.execution.startedAt) / 60000) : null,
  }));

  const total = list.length;
  const completed = list.filter((r) => r.status === 'COMPLETED').length;
  const canceled = list.filter((r) => r.status === 'CANCELED').length;
  const notDone = list.filter((r) => r.status === 'NOT_DONE').length;
  const late = list.filter((r) => r.displayStatus === 'LATE').length;
  const pending = list.filter((r) => ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED', 'EN_ROUTE', 'IN_PROGRESS'].includes(r.status)).length;
  const base = total - canceled;
  const summary = { total, completed, canceled, notDone, late, pending, completionRate: base ? Math.round((completed / base) * 1000) / 10 : 0 };

  const map = new Map<string, { name: string; total: number; completed: number; notDone: number; canceled: number; late: number; minutes: number; timed: number }>();
  for (const r of list) {
    const g = map.get(r.employeeId) ?? { name: r.employee, total: 0, completed: 0, notDone: 0, canceled: 0, late: 0, minutes: 0, timed: 0 };
    g.total++;
    if (r.status === 'COMPLETED') g.completed++;
    if (r.status === 'NOT_DONE') g.notDone++;
    if (r.status === 'CANCELED') g.canceled++;
    if (r.displayStatus === 'LATE') g.late++;
    if (r.durationMin != null) { g.minutes += r.durationMin; g.timed++; }
    map.set(r.employeeId, g);
  }
  const byEmployee = [...map.values()].map((g) => ({
    name: g.name, total: g.total, completed: g.completed, notDone: g.notDone, canceled: g.canceled, late: g.late,
    avgDuration: g.timed ? Math.round(g.minutes / g.timed) : null,
    rate: g.total - g.canceled ? Math.round((g.completed / (g.total - g.canceled)) * 1000) / 10 : 0,
  })).sort((a, b) => b.completed - a.completed);

  return { type, summary, rows: list, byEmployee, truncated: rows.length === 5000 };
});
