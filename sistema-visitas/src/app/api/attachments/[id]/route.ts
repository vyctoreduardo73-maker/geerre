import { prisma } from '@/lib/prisma';
import { route, clientIp } from '@/lib/api';
import { ApiError, isStaff, requireUser } from '@/lib/auth';
import { addHistory, audit } from '@/lib/audit';
import { appointmentScope } from '@/lib/appointments';

type Ctx = { params: Promise<{ id: string }> };

async function load(id: string, u: Awaited<ReturnType<typeof requireUser>>) {
  const att = await prisma.attachment.findFirst({ where: { id, appointment: appointmentScope(u) }, include: { appointment: { select: { id: true, status: true } } } });
  if (!att) throw new ApiError(404, 'Anexo não encontrado.');
  return att;
}

export const GET = route<Ctx>(async (req, { params }) => {
  const u = await requireUser();
  const att = await load((await params).id, u);
  const inline = new URL(req.url).searchParams.get('download') !== '1' && /^(image\/|application\/pdf)/.test(att.mimeType);
  return new Response(new Uint8Array(att.data), {
    headers: {
      'Content-Type': att.mimeType,
      'Content-Length': String(att.size),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(att.fileName)}`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
});

export const DELETE = route<Ctx>(async (req, { params }) => {
  const u = await requireUser();
  const att = await load((await params).id, u);
  if (att.appointment.status === 'COMPLETED' && u.role !== 'ADMIN') throw new ApiError(403, 'Anexos de visitas concluídas fazem parte do histórico e não podem ser removidos.');
  if (!isStaff(u) && att.uploadedById !== u.id) throw new ApiError(403, 'Você só pode remover anexos enviados por você.');
  await prisma.$transaction(async (tx) => {
    await tx.attachment.delete({ where: { id: att.id } });
    await addHistory(tx, u, att.appointmentId, 'Anexo removido', { details: { arquivo: att.fileName } });
  });
  await audit(u, 'DELETE', 'Attachment', att.id, { file: att.fileName, appointmentId: att.appointmentId }, clientIp(req));
  return { ok: true };
});
