// Regras de negócio dos agendamentos
import { prisma } from './prisma';
import { ApiError, type CurrentUser, isStaff } from './auth';
import { BLOCKING_STATUSES, OPEN_STATUSES, STATUSES } from './constants';
import type { Prisma, VisitStatus } from '@prisma/client';
import { fmtDateTime, fmtTime } from './format';

// Funcionário vê apenas as próprias visitas
export function appointmentScope(u: CurrentUser): Prisma.AppointmentWhereInput {
  if (isStaff(u)) return { companyId: u.companyId };
  return { companyId: u.companyId, employeeId: u.employeeId ?? '__none__' };
}

export async function getAppointmentOr404(u: CurrentUser, id: string) {
  const a = await prisma.appointment.findFirst({ where: { id, ...appointmentScope(u) }, include: { execution: true } });
  if (!a) throw new ApiError(404, 'Visita não encontrada.');
  return a;
}

export async function findConflicts(companyId: string, employeeId: string, startAt: Date, endAt: Date, ignoreId?: string) {
  return prisma.appointment.findMany({
    where: {
      companyId,
      employeeId,
      id: ignoreId ? { not: ignoreId } : undefined,
      status: { in: BLOCKING_STATUSES as VisitStatus[] },
      startAt: { lt: endAt },
      endAt: { gt: startAt },
    },
    include: { client: { select: { name: true } } },
    orderBy: { startAt: 'asc' },
  });
}

export async function assertNoConflict(companyId: string, employeeId: string, startAt: Date, endAt: Date, ignoreId?: string) {
  const c = await findConflicts(companyId, employeeId, startAt, endAt, ignoreId);
  if (c.length) {
    const tz = (await prisma.company.findUnique({ where: { id: companyId }, select: { timezone: true } }))?.timezone;
    const list = c.map((x) => `#${x.code} ${x.client.name} (${fmtDateTime(x.startAt, tz)}–${fmtTime(x.endAt, tz)})`).join('; ');
    throw new ApiError(409, `Conflito de horário: o funcionário já possui visita neste período: ${list}.`, { conflicts: c.map((x) => x.id) });
  }
}

export async function assertRefs(companyId: string, clientId: string, employeeId: string) {
  const [client, employee] = await Promise.all([
    prisma.client.findFirst({ where: { id: clientId, companyId }, select: { id: true } }),
    prisma.employee.findFirst({ where: { id: employeeId, companyId }, select: { id: true, active: true } }),
  ]);
  if (!client) throw new ApiError(400, 'Cliente inválido.');
  if (!employee) throw new ApiError(400, 'Funcionário inválido.');
  if (!employee.active) throw new ApiError(400, 'Este funcionário está inativo.');
}

export const appointmentInclude = {
  client: { select: { id: true, name: true, phone: true, whatsapp: true, city: true, district: true } },
  employee: { select: { id: true, name: true, color: true } },
} satisfies Prisma.AppointmentInclude;

export function buildFilter(sp: URLSearchParams): Prisma.AppointmentWhereInput {
  const where: Prisma.AppointmentWhereInput = {};
  const from = sp.get('from'), to = sp.get('to');
  if (from || to) where.startAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(to) } : {}) };
  const statuses = (sp.get('status') ?? '').split(',').filter(Boolean);
  const and: Prisma.AppointmentWhereInput[] = [];
  if (statuses.length) {
    const real = statuses.filter((s) => (STATUSES as readonly string[]).includes(s)) as VisitStatus[];
    const or: Prisma.AppointmentWhereInput[] = [];
    if (real.length) or.push({ status: { in: real } });
    if (statuses.includes('LATE')) or.push({ status: { in: OPEN_STATUSES as VisitStatus[] }, startAt: { lt: new Date() } });
    and.push({ OR: or });
  }
  if (sp.get('employeeId')) where.employeeId = sp.get('employeeId')!;
  if (sp.get('clientId')) where.clientId = sp.get('clientId')!;
  if (sp.get('type')) where.type = sp.get('type')!;
  if (sp.get('city')) where.client = { city: { contains: sp.get('city')!, mode: 'insensitive' } };
  if (sp.get('rescheduleRequested') === '1') where.rescheduleRequestedAt = { not: null };
  const q = (sp.get('q') ?? '').trim();
  if (q) {
    const or: Prisma.AppointmentWhereInput[] = [
      { subject: { contains: q, mode: 'insensitive' } },
      { address: { contains: q, mode: 'insensitive' } },
      { client: { name: { contains: q, mode: 'insensitive' } } },
      { employee: { name: { contains: q, mode: 'insensitive' } } },
    ];
    if (/^#?\d+$/.test(q)) or.push({ code: Number(q.replace('#', '')) });
    and.push({ OR: or });
  }
  if (and.length) where.AND = and;
  return where;
}

