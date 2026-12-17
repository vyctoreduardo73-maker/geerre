import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { appointmentSchema } from '@/lib/schemas';
import { addHistory, audit } from '@/lib/audit';
import { appointmentScope, assertNoConflict, assertRefs, getAppointmentOr404 } from '@/lib/appointments';
import { notifyAppointment } from '@/lib/notify';
import { FINAL_STATUSES, PRIORITY_LABEL, type Status } from '@/lib/constants';

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await requireUser();
  const { id } = await params;
  const a = await prisma.appointment.findFirst({
    where: { id, ...appointmentScope(u) },
    include: {
      client: true,
      employee: { select: { id: true, name: true, phone: true, color: true, userId: true } },
      createdBy: { select: { name: true } },
      execution: true,
      history: { orderBy: { createdAt: 'asc' } },
      attachments: { select: { id: true, uploadedById: true, fileName: true, mimeType: true, size: true, stage: true, createdAt: true, uploadedBy: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });
  if (!a) throw new ApiError(404, 'Visita não encontrada.');
  return a;
});

const LABELS: Record<string, string> = { clientId: 'Cliente', employeeId: 'Responsável', startAt: 'Início', endAt: 'Término', type: 'Tipo', address: 'Endereço', subject: 'Assunto', description: 'Descrição', priority: 'Prioridade', notes: 'Observações' };

export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  const { id } = await params;
  const cur = await getAppointmentOr404(u, id);
  if (FINAL_STATUSES.includes(cur.status as Status)) throw new ApiError(400, 'Visitas concluídas, canceladas ou não realizadas não podem ser editadas. Use "Duplicar" para criar uma nova.');
  const d = appointmentSchema.parse(await body(req));
  await assertRefs(u.companyId, d.clientId, d.employeeId);
  await assertNoConflict(u.companyId, d.employeeId, d.startAt, d.endAt, id);

  const changes: Record<string, { de: unknown; para: unknown }> = {};
  for (const k of Object.keys(LABELS) as (keyof typeof d)[]) {
    const before = cur[k as keyof typeof cur];
    const after = d[k];
    const b = before instanceof Date ? before.toISOString() : before ?? null;
    const a = after instanceof Date ? after.toISOString() : after ?? null;
    if (b !== a) changes[LABELS[k]] = { de: b, para: a };
  }
  if (!Object.keys(changes).length) return cur;
  // Mostra nomes em vez de identificadores internos no histórico
  if (changes['Responsável']) {
    const es = await prisma.employee.findMany({ where: { id: { in: [cur.employeeId, d.employeeId] } }, select: { id: true, name: true } });
    const n = (id: unknown) => es.find((e) => e.id === id)?.name ?? id;
    changes['Responsável'] = { de: n(changes['Responsável'].de), para: n(changes['Responsável'].para) };
  }
  if (changes['Cliente']) {
    const cs = await prisma.client.findMany({ where: { id: { in: [cur.clientId, d.clientId] } }, select: { id: true, name: true } });
    const n = (id: unknown) => cs.find((c) => c.id === id)?.name ?? id;
    changes['Cliente'] = { de: n(changes['Cliente'].de), para: n(changes['Cliente'].para) };
  }
  if (changes['Prioridade']) changes['Prioridade'] = { de: PRIORITY_LABEL[String(changes['Prioridade'].de)], para: PRIORITY_LABEL[String(changes['Prioridade'].para)] };
  const timeChanged = cur.startAt.getTime() !== d.startAt.getTime() || cur.employeeId !== d.employeeId;

  const updated = await prisma.$transaction(async (tx) => {
    const a = await tx.appointment.update({ where: { id }, data: d });
    if (timeChanged) await tx.reminderLog.deleteMany({ where: { appointmentId: id } });
    await addHistory(tx, u, id, 'Agendamento alterado', { details: changes });
    return a;
  });
  await audit(u, 'UPDATE', 'Appointment', id, { code: cur.code, changes }, clientIp(req));
  await notifyAppointment(id, 'UPDATED', { actorId: u.id, extra: `Alterado: ${Object.keys(changes).join(', ')}` });
  return updated;
});

// Exclusão definitiva: apenas administrador e nunca para visitas concluídas
export const DELETE = route<Ctx>(async (req, { params }) => {
  const u = await requireUser(['ADMIN']);
  const { id } = await params;
  const cur = await getAppointmentOr404(u, id);
  if (cur.status === 'COMPLETED' || cur.execution?.startedAt) throw new ApiError(403, 'Visitas iniciadas ou concluídas fazem parte do histórico permanente e não podem ser excluídas.');
  await prisma.appointment.delete({ where: { id } });
  await audit(u, 'DELETE', 'Appointment', id, { code: cur.code, status: cur.status, startAt: cur.startAt }, clientIp(req));
  return { ok: true };
});
