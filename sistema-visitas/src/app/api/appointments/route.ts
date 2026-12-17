import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { appointmentSchema } from '@/lib/schemas';
import { addHistory, audit } from '@/lib/audit';
import { appointmentInclude, appointmentScope, assertNoConflict, assertRefs, buildFilter } from '@/lib/appointments';
import { notifyAppointment } from '@/lib/notify';

export const GET = route(async (req) => {
  const u = await requireUser();
  const sp = new URL(req.url).searchParams;
  const take = Math.min(1000, Math.max(1, Number(sp.get('limit') ?? 500)));
  const order = sp.get('order') === 'desc' ? 'desc' : 'asc';
  return prisma.appointment.findMany({
    where: { AND: [appointmentScope(u), buildFilter(sp)] },
    include: appointmentInclude,
    orderBy: { startAt: order },
    take,
  });
});

export const POST = route(async (req) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  const d = appointmentSchema.parse(await body(req));
  await assertRefs(u.companyId, d.clientId, d.employeeId);
  await assertNoConflict(u.companyId, d.employeeId, d.startAt, d.endAt);
  const emp = await prisma.employee.findUnique({ where: { id: d.employeeId }, select: { name: true } });
  const a = await prisma.$transaction(async (tx) => {
    const a = await tx.appointment.create({ data: { ...d, companyId: u.companyId, createdById: u.id } });
    await addHistory(tx, u, a.id, 'Agendamento criado', { to: 'SCHEDULED', details: { inicio: d.startAt, fim: d.endAt, responsavel: emp?.name } });
    return a;
  });
  await audit(u, 'CREATE', 'Appointment', a.id, { code: a.code }, clientIp(req));
  await notifyAppointment(a.id, 'NEW', { actorId: u.id });
  return a;
});
