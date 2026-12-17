// Fluxo de execução e ações sobre uma visita
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { ApiError, isStaff, requireUser, type CurrentUser } from '@/lib/auth';
import { addHistory, audit } from '@/lib/audit';
import { assertNoConflict, getAppointmentOr404 } from '@/lib/appointments';
import { notifyAppointment, type NotifyType } from '@/lib/notify';
import { STATUS_LABEL, type Status } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import type { VisitStatus } from '@prisma/client';

type Ctx = { params: Promise<{ id: string }> };

const geo = z.object({
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  accuracy: z.number().nullable().optional(),
}).optional().nullable();

// Horário real da ação, enviado quando o celular estava sem sinal e sincronizou depois
const occurredAt = z.coerce.date().optional().nullable();
const FIELD_ACTIONS = ['confirm', 'depart', 'start', 'finish', 'not_done', 'note'];
const MAX_OFFLINE_MS = 72 * 3600_000;

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('depart') }),
  z.object({ action: z.literal('start'), geo }),
  z.object({
    action: z.literal('finish'),
    report: z.string().trim().min(3, 'Descreva o relatório da visita.').max(10000),
    observations: z.string().trim().max(5000).optional().nullable(),
    result: z.enum(['SUCCESS', 'PARTIAL', 'FAILED'], { error: 'Informe o resultado.' }),
    needsReturn: z.boolean().default(false),
    returnNotes: z.string().trim().max(2000).optional().nullable(),
    geo,
  }),
  z.object({ action: z.literal('not_done'), reason: z.string().trim().min(3, 'Informe o motivo.').max(2000) }),
  z.object({ action: z.literal('cancel'), reason: z.string().trim().min(3, 'Informe o motivo do cancelamento.').max(2000) }),
  z.object({
    action: z.literal('reschedule'),
    startAt: z.coerce.date(), endAt: z.coerce.date(),
    employeeId: z.string().optional(),
    reason: z.string().trim().max(2000).optional().nullable(),
  }),
  z.object({ action: z.literal('request_reschedule'), reason: z.string().trim().min(3, 'Informe o motivo.').max(2000), suggestion: z.string().trim().max(200).optional().nullable() }),
  z.object({ action: z.literal('duplicate'), startAt: z.coerce.date(), endAt: z.coerce.date(), employeeId: z.string().optional() }),
  z.object({ action: z.literal('note'), text: z.string().trim().min(2, 'Escreva a ocorrência.').max(5000) }),
]);

const OPEN: Status[] = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'];

function assertOwnerOrStaff(u: CurrentUser, employeeId: string) {
  if (!isStaff(u) && u.employeeId !== employeeId) throw new ApiError(403, 'Esta visita não está atribuída a você.');
}
function assertFrom(cur: Status, allowed: Status[], what: string) {
  if (!allowed.includes(cur)) throw new ApiError(400, `Não é possível ${what}: a visita está "${STATUS_LABEL[cur]}".`);
}

export const POST = route<Ctx>(async (req, { params }) => {
  const u = await requireUser();
  const { id } = await params;
  const raw = await body(req);
  const d = schema.parse(raw);
  const a = await getAppointmentOr404(u, id);
  const cur = a.status as Status;
  const serverNow = new Date();
  let now = serverNow;
  let offline = false;
  if (raw && typeof raw === 'object' && 'occurredAt' in raw && raw.occurredAt != null) {
    if (!FIELD_ACTIONS.includes(d.action)) throw new ApiError(400, 'Esta ação não pode ser registrada com horário anterior.');
    const t = occurredAt.parse(raw.occurredAt)!;
    if (Number.isNaN(t.getTime())) throw new ApiError(400, 'Horário da ação inválido.');
    if (t.getTime() > serverNow.getTime() + 2 * 60_000) throw new ApiError(400, 'O horário da ação não pode estar no futuro.');
    if (t.getTime() < serverNow.getTime() - MAX_OFFLINE_MS) throw new ApiError(400, 'Ação registrada sem conexão há mais de 72 horas. Peça ao gestor para lançar manualmente.');
    now = t > serverNow ? serverNow : t;
    offline = true;
  }
  let notify: NotifyType | null = null;
  let notifyExtra: string | undefined;
  let result: unknown = { ok: true };

  const setStatus = async (to: VisitStatus, action: string, details?: unknown, visitData?: Record<string, unknown>, apptData?: Record<string, unknown>) => {
    await prisma.$transaction(async (tx) => {
      await tx.appointment.update({ where: { id }, data: { status: to, ...(apptData ?? {}) } });
      const vd = visitData && offline ? { ...visitData, offlineSynced: true } : visitData;
      if (vd) await tx.visit.upsert({ where: { appointmentId: id }, create: { appointmentId: id, ...vd }, update: vd });
      const det = offline ? { ...((details as object) ?? {}), registradoSemConexao: true, horarioReal: now.toISOString(), sincronizadoEm: serverNow.toISOString() } : details;
      await addHistory(tx, u, id, offline ? `${action} (sem conexão)` : action, { from: a.status, to, details: det });
    });
  };

  switch (d.action) {
    case 'confirm':
      assertOwnerOrStaff(u, a.employeeId);
      assertFrom(cur, ['SCHEDULED', 'RESCHEDULED'], 'confirmar');
      await setStatus('CONFIRMED', 'Presença confirmada', undefined, { confirmedAt: now });
      break;

    case 'depart':
      assertOwnerOrStaff(u, a.employeeId);
      assertFrom(cur, OPEN, 'iniciar deslocamento');
      await setStatus('EN_ROUTE', 'Deslocamento iniciado', undefined, { departedAt: now });
      break;

    case 'start': {
      assertOwnerOrStaff(u, a.employeeId);
      assertFrom(cur, [...OPEN, 'EN_ROUTE'], 'iniciar a visita');
      const g = d.geo ?? {};
      await setStatus('IN_PROGRESS', 'Visita iniciada', { latitude: g.latitude ?? null, longitude: g.longitude ?? null, precisao: g.accuracy ?? null, gps: g.latitude != null ? 'autorizado' : 'não informado' }, {
        startedAt: now, startedByName: u.name, startLatitude: g.latitude ?? null, startLongitude: g.longitude ?? null, startAccuracy: g.accuracy ?? null,
      }, { rescheduleRequestedAt: null, rescheduleReason: null });
      notify = 'STARTED';
      break;
    }

    case 'finish': {
      assertOwnerOrStaff(u, a.employeeId);
      assertFrom(cur, ['IN_PROGRESS'], 'finalizar');
      await setStatus('COMPLETED', 'Visita finalizada', { resultado: d.result, retorno: d.needsReturn, relatorio: d.report, observacoes: d.observations ?? null }, {
        finishedAt: now, report: d.report, observations: d.observations ?? null, result: d.result, needsReturn: d.needsReturn, returnNotes: d.returnNotes ?? null,
        finishLatitude: d.geo?.latitude ?? null, finishLongitude: d.geo?.longitude ?? null,
      });
      notify = 'COMPLETED';
      notifyExtra = d.needsReturn ? 'Necessita retorno' : undefined;
      break;
    }

    case 'not_done':
      assertOwnerOrStaff(u, a.employeeId);
      assertFrom(cur, [...OPEN, 'EN_ROUTE', 'IN_PROGRESS'], 'marcar como não realizada');
      await setStatus('NOT_DONE', 'Visita não realizada', { motivo: d.reason }, { notDoneReason: d.reason });
      notify = 'NOT_DONE';
      notifyExtra = `Motivo: ${d.reason}`;
      break;

    case 'cancel':
      if (!isStaff(u)) throw new ApiError(403, 'Apenas gerentes e administradores podem cancelar visitas.');
      assertFrom(cur, [...OPEN, 'EN_ROUTE', 'NOT_DONE'], 'cancelar');
      await setStatus('CANCELED', 'Visita cancelada', { motivo: d.reason });
      notify = 'CANCELED';
      notifyExtra = `Motivo: ${d.reason}`;
      break;

    case 'reschedule': {
      if (!isStaff(u)) throw new ApiError(403, 'Apenas gerentes e administradores podem reagendar. Use "Solicitar reagendamento".');
      assertFrom(cur, [...OPEN, 'EN_ROUTE', 'NOT_DONE', 'CANCELED'], 'reagendar');
      if (d.endAt <= d.startAt) throw new ApiError(400, 'O término deve ser depois do início.');
      const employeeId = d.employeeId || a.employeeId;
      if (employeeId !== a.employeeId) {
        const e = await prisma.employee.findFirst({ where: { id: employeeId, companyId: u.companyId, active: true } });
        if (!e) throw new ApiError(400, 'Funcionário inválido.');
      }
      await assertNoConflict(u.companyId, employeeId, d.startAt, d.endAt, id);
      await prisma.$transaction(async (tx) => {
        await tx.appointment.update({ where: { id }, data: { status: 'RESCHEDULED', startAt: d.startAt, endAt: d.endAt, employeeId, rescheduleRequestedAt: null, rescheduleReason: null } });
        await tx.reminderLog.deleteMany({ where: { appointmentId: id } });
        await tx.visit.updateMany({ where: { appointmentId: id }, data: { confirmedAt: null, departedAt: null, notDoneReason: null } });
        await addHistory(tx, u, id, 'Visita reagendada', {
          from: a.status, to: 'RESCHEDULED',
          details: { de: { inicio: a.startAt, fim: a.endAt }, para: { inicio: d.startAt, fim: d.endAt }, ...(employeeId !== a.employeeId ? { novoResponsavel: (await prisma.employee.findUnique({ where: { id: employeeId }, select: { name: true } }))?.name } : {}), motivo: d.reason ?? null },
        });
      });
      notify = 'RESCHEDULED';
      const tz = (await prisma.company.findUnique({ where: { id: u.companyId }, select: { timezone: true } }))?.timezone;
      notifyExtra = `De ${fmtDateTime(a.startAt, tz)} para ${fmtDateTime(d.startAt, tz)}`;
      break;
    }

    case 'request_reschedule':
      assertOwnerOrStaff(u, a.employeeId);
      assertFrom(cur, [...OPEN, 'EN_ROUTE'], 'solicitar reagendamento');
      await prisma.$transaction(async (tx) => {
        const reason = d.suggestion ? `${d.reason} (sugestão: ${d.suggestion})` : d.reason;
        await tx.appointment.update({ where: { id }, data: { rescheduleRequestedAt: now, rescheduleReason: reason } });
        await addHistory(tx, u, id, 'Reagendamento solicitado', { details: { motivo: d.reason, sugestao: d.suggestion ?? null } });
      });
      notify = 'RESCHEDULE_REQUEST';
      notifyExtra = `Motivo: ${d.reason}`;
      break;

    case 'duplicate': {
      if (!isStaff(u)) throw new ApiError(403, 'Apenas gerentes e administradores podem duplicar visitas.');
      if (d.endAt <= d.startAt) throw new ApiError(400, 'O término deve ser depois do início.');
      const employeeId = d.employeeId || a.employeeId;
      const e = await prisma.employee.findFirst({ where: { id: employeeId, companyId: u.companyId, active: true } });
      if (!e) throw new ApiError(400, 'Funcionário inválido ou inativo.');
      await assertNoConflict(u.companyId, employeeId, d.startAt, d.endAt);
      const copy = await prisma.$transaction(async (tx) => {
        const c = await tx.appointment.create({
          data: { companyId: a.companyId, clientId: a.clientId, employeeId, createdById: u.id, startAt: d.startAt, endAt: d.endAt, type: a.type, address: a.address, subject: a.subject, description: a.description, priority: a.priority, notes: a.notes },
        });
        await addHistory(tx, u, c.id, 'Agendamento criado (duplicado)', { to: 'SCHEDULED', details: { origem: `#${a.code}` } });
        await addHistory(tx, u, id, 'Agendamento duplicado', { details: { novo: `#${c.code}` } });
        return c;
      });
      await audit(u, 'DUPLICATE', 'Appointment', copy.id, { from: a.code, code: copy.code }, clientIp(req));
      await notifyAppointment(copy.id, 'NEW', { actorId: u.id });
      return { ok: true, id: copy.id };
    }

    case 'note':
      assertOwnerOrStaff(u, a.employeeId);
      await prisma.$transaction((tx) => addHistory(tx, u, id, offline ? 'Ocorrência registrada (sem conexão)' : 'Ocorrência registrada', { details: offline ? { texto: d.text, registradoSemConexao: true, horarioReal: now.toISOString() } : { texto: d.text } }));
      break;
  }

  await audit(u, `VISIT_${d.action.toUpperCase()}`, 'Appointment', id, { code: a.code }, clientIp(req));
  if (notify) await notifyAppointment(id, notify, { actorId: u.id, extra: notifyExtra });
  return result;
});
