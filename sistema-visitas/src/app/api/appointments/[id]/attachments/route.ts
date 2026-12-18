import { prisma } from '@/lib/prisma';
import { route, clientIp } from '@/lib/api';
import { ApiError, isStaff, requireUser } from '@/lib/auth';
import { addHistory, audit } from '@/lib/audit';
import { getAppointmentOr404 } from '@/lib/appointments';
import { MAX_UPLOAD_BYTES } from '@/lib/constants';

type Ctx = { params: Promise<{ id: string }> };
const ALLOWED = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf|text\/plain|application\/(msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|vnd\.ms-excel))$/;

export const POST = route<Ctx>(async (req, { params }) => {
  const u = await requireUser();
  const { id } = await params;
  const a = await getAppointmentOr404(u, id);
  if (!isStaff(u) && a.employeeId !== u.employeeId) throw new ApiError(403, 'Esta visita não está atribuída a você.');
  const form = await req.formData();
  const files = form.getAll('files').filter((f): f is File => typeof f === 'object' && 'arrayBuffer' in f);
  if (!files.length) throw new ApiError(400, 'Nenhum arquivo enviado.');
  if (files.length > 10) throw new ApiError(400, 'Envie no máximo 10 arquivos por vez.');
  const stage = ['IN_PROGRESS', 'COMPLETED', 'EN_ROUTE'].includes(a.status) ? 'EXECUTION' : 'SCHEDULING';
  const saved: { id: string; fileName: string; mimeType: string; size: number; stage: string; createdAt: Date }[] = [];
  for (const f of files) {
    if (f.size > MAX_UPLOAD_BYTES) throw new ApiError(400, `"${f.name}" ultrapassa 10 MB.`);
    if (!ALLOWED.test(f.type)) throw new ApiError(400, `Tipo de arquivo não permitido: ${f.name}`);
    const data = Buffer.from(await f.arrayBuffer());
    const fileName = f.name.replace(/[^\w.\- ()À-ú]/g, '_').slice(0, 150) || 'arquivo';
    saved.push(await prisma.attachment.create({
      data: { appointmentId: id, uploadedById: u.id, fileName, mimeType: f.type, size: f.size, data, stage },
      select: { id: true, fileName: true, mimeType: true, size: true, stage: true, createdAt: true },
    }));
  }
  await prisma.$transaction((tx) => addHistory(tx, u, id, 'Anexos adicionados', { details: { arquivos: saved.map((s) => s.fileName) } }));
  await audit(u, 'UPLOAD', 'Appointment', id, { files: saved.map((s) => s.fileName) }, clientIp(req));
  return saved;
});
