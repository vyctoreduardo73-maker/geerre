import { prisma } from '@/lib/prisma';
import { route } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { appointmentInclude } from '@/lib/appointments';
import { Prisma } from '@prisma/client';

const validTz = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

export const GET = route(async (req) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  const sp = new URL(req.url).searchParams;
  const from = new Date(sp.get('from') ?? '');
  const to = new Date(sp.get('to') ?? '');
  const todayStart = new Date(sp.get('todayStart') ?? '');
  const todayEnd = new Date(sp.get('todayEnd') ?? '');
  if ([from, to, todayStart, todayEnd].some((d) => isNaN(+d))) throw new ApiError(400, 'Período inválido.');
  const tz = validTz(sp.get('tz') ?? '') ? sp.get('tz')! : 'America/Sao_Paulo';
  const gran = (['day', 'week', 'month'] as const).find((g) => g === sp.get('granularity')) ?? 'day';
  const now = new Date();
  const cid = u.companyId;
  const inPeriod = { companyId: cid, startAt: { gte: from, lt: to } };
  const OPEN = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] as const;

  const [byStatus, today, late, clients, upcoming, rescheduleRequests, inProgress] = await Promise.all([
    prisma.appointment.groupBy({ by: ['status'], where: inPeriod, _count: { _all: true } }),
    prisma.appointment.count({ where: { companyId: cid, startAt: { gte: todayStart, lt: todayEnd }, status: { not: 'CANCELED' } } }),
    prisma.appointment.count({ where: { companyId: cid, status: { in: [...OPEN] }, startAt: { lt: now } } }),
    prisma.client.count({ where: { companyId: cid } }),
    prisma.appointment.findMany({ where: { companyId: cid, status: { in: [...OPEN] }, startAt: { gte: now } }, include: appointmentInclude, orderBy: { startAt: 'asc' }, take: 8 }),
    prisma.appointment.findMany({ where: { companyId: cid, rescheduleRequestedAt: { not: null }, status: { in: [...OPEN, 'EN_ROUTE'] } }, include: appointmentInclude, orderBy: { rescheduleRequestedAt: 'desc' }, take: 10 }),
    prisma.appointment.findMany({ where: { companyId: cid, status: { in: ['EN_ROUTE', 'IN_PROGRESS'] } }, include: appointmentInclude, orderBy: { startAt: 'asc' }, take: 10 }),
  ]);
  const count = (s: string[]) => byStatus.filter((b) => s.includes(b.status)).reduce((n, b) => n + b._count._all, 0);
  const total = count(['SCHEDULED', 'CONFIRMED', 'EN_ROUTE', 'IN_PROGRESS', 'COMPLETED', 'NOT_DONE', 'RESCHEDULED', 'CANCELED']);
  const completed = count(['COMPLETED']);
  const canceled = count(['CANCELED']);
  const notDone = count(['NOT_DONE']);
  const pending = count(['SCHEDULED', 'CONFIRMED', 'RESCHEDULED', 'EN_ROUTE', 'IN_PROGRESS']);
  const base = total - canceled;

  // Série temporal no fuso do usuário
  const histFrom = new Date(sp.get('seriesFrom') ?? from.toISOString());
  const histTo = new Date(sp.get('seriesTo') ?? to.toISOString());
  const series = await prisma.$queryRaw<{ bucket: Date; completed: bigint; pending: bigint; canceled: bigint; total: bigint }[]>(Prisma.sql`
    SELECT date_trunc(${gran}, "startAt" AT TIME ZONE 'UTC' AT TIME ZONE ${tz}) AS bucket,
      COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed,
      COUNT(*) FILTER (WHERE status IN ('SCHEDULED','CONFIRMED','RESCHEDULED','EN_ROUTE','IN_PROGRESS')) AS pending,
      COUNT(*) FILTER (WHERE status IN ('CANCELED','NOT_DONE')) AS canceled,
      COUNT(*) AS total
    FROM "Appointment"
    WHERE "companyId" = ${cid} AND "startAt" >= ${histFrom} AND "startAt" < ${histTo}
    GROUP BY 1 ORDER BY 1`);

  const [byEmp, byClient] = await Promise.all([
    prisma.$queryRaw<{ id: string; name: string; color: string; total: bigint; completed: bigint; not_done: bigint; late: bigint }[]>(Prisma.sql`
      SELECT e.id, e.name, e.color,
        COUNT(a.id) AS total,
        COUNT(a.id) FILTER (WHERE a.status = 'COMPLETED') AS completed,
        COUNT(a.id) FILTER (WHERE a.status = 'NOT_DONE') AS not_done,
        COUNT(a.id) FILTER (WHERE a.status IN ('SCHEDULED','CONFIRMED','RESCHEDULED') AND a."startAt" < now()) AS late
      FROM "Employee" e
      LEFT JOIN "Appointment" a ON a."employeeId" = e.id AND a."startAt" >= ${from} AND a."startAt" < ${to} AND a.status <> 'CANCELED'
      WHERE e."companyId" = ${cid} AND (e.active OR a.id IS NOT NULL)
      GROUP BY e.id ORDER BY total DESC, e.name`),
    prisma.$queryRaw<{ id: string; name: string; total: bigint; completed: bigint }[]>(Prisma.sql`
      SELECT c.id, c.name, COUNT(a.id) AS total, COUNT(a.id) FILTER (WHERE a.status = 'COMPLETED') AS completed
      FROM "Appointment" a JOIN "Client" c ON c.id = a."clientId"
      WHERE a."companyId" = ${cid} AND a."startAt" >= ${from} AND a."startAt" < ${to}
      GROUP BY c.id ORDER BY total DESC LIMIT 10`),
  ]);
  const n = (v: bigint) => Number(v);

  return {
    kpis: { total, today, completed, pending, canceled, notDone, late, clients, completionRate: base > 0 ? Math.round((completed / base) * 1000) / 10 : 0 },
    byStatus: Object.fromEntries(byStatus.map((b) => [b.status, b._count._all])),
    series: series.map((s) => ({ bucket: s.bucket, completed: n(s.completed), pending: n(s.pending), canceled: n(s.canceled), total: n(s.total) })),
    byEmployee: byEmp.map((e) => ({ id: e.id, name: e.name, color: e.color, total: n(e.total), completed: n(e.completed), notDone: n(e.not_done), late: n(e.late), rate: n(e.total) ? Math.round((n(e.completed) / n(e.total)) * 100) : 0 })),
    byClient: byClient.map((c) => ({ id: c.id, name: c.name, total: n(c.total), completed: n(c.completed) })),
    upcoming, rescheduleRequests, inProgress,
  };
});
