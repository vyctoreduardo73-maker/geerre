import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { ApiError, isStaff, requireUser } from '@/lib/auth';
import { clientSchema } from '@/lib/schemas';
import { audit } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await requireUser();
  const { id } = await params;
  const client = await prisma.client.findFirst({ where: { id, companyId: u.companyId } });
  if (!client) throw new ApiError(404, 'Cliente não encontrado.');
  // Funcionário só acessa clientes das suas próprias visitas
  const apptWhere = isStaff(u) ? { clientId: id } : { clientId: id, employeeId: u.employeeId ?? '__none__' };
  const appointments = await prisma.appointment.findMany({
    where: apptWhere,
    orderBy: { startAt: 'desc' },
    take: 200,
    include: { employee: { select: { name: true } }, execution: { select: { result: true, finishedAt: true, needsReturn: true } } },
  });
  if (!isStaff(u) && appointments.length === 0) throw new ApiError(403, 'Você não tem acesso a este cliente.');
  return { client, appointments };
});

export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  const { id } = await params;
  const data = clientSchema.parse(await body(req));
  const found = await prisma.client.findFirst({ where: { id, companyId: u.companyId } });
  if (!found) throw new ApiError(404, 'Cliente não encontrado.');
  const c = await prisma.client.update({ where: { id }, data });
  await audit(u, 'UPDATE', 'Client', id, { name: c.name }, clientIp(req));
  return c;
});

export const DELETE = route<Ctx>(async (req, { params }) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  const { id } = await params;
  const found = await prisma.client.findFirst({ where: { id, companyId: u.companyId }, include: { _count: { select: { appointments: true } } } });
  if (!found) throw new ApiError(404, 'Cliente não encontrado.');
  if (found._count.appointments > 0) throw new ApiError(409, 'Este cliente possui visitas no histórico e não pode ser excluído. O histórico é permanente.');
  await prisma.client.delete({ where: { id } });
  await audit(u, 'DELETE', 'Client', id, { name: found.name }, clientIp(req));
  return { ok: true };
});
