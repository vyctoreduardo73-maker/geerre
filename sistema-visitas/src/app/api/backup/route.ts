// Exportação completa dos dados da empresa em JSON (backup lógico)
import { prisma } from '@/lib/prisma';
import { route, clientIp } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { audit } from '@/lib/audit';

export const GET = route(async (req) => {
  const u = await requireUser(['ADMIN']);
  const cid = u.companyId;
  const [company, users, employees, clients, appointments, visits, history, attachments, notifications, auditLogs] = await Promise.all([
    prisma.company.findUnique({ where: { id: cid } }),
    prisma.user.findMany({ where: { companyId: cid }, select: { id: true, name: true, email: true, role: true, active: true, createdAt: true } }),
    prisma.employee.findMany({ where: { companyId: cid } }),
    prisma.client.findMany({ where: { companyId: cid } }),
    prisma.appointment.findMany({ where: { companyId: cid } }),
    prisma.visit.findMany({ where: { appointment: { companyId: cid } } }),
    prisma.visitHistory.findMany({ where: { appointment: { companyId: cid } } }),
    prisma.attachment.findMany({ where: { appointment: { companyId: cid } }, select: { id: true, appointmentId: true, fileName: true, mimeType: true, size: true, stage: true, createdAt: true } }),
    prisma.notification.findMany({ where: { companyId: cid } }),
    prisma.auditLog.findMany({ where: { companyId: cid } }),
  ]);
  await audit(u, 'BACKUP_EXPORT', 'Company', cid, null, clientIp(req));
  const json = JSON.stringify({ exportedAt: new Date(), version: 1, company, users, employees, clients, appointments, visits, history, attachments, notifications, auditLogs }, null, 2);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(json, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="backup-visitas-${date}.json"` } });
});
