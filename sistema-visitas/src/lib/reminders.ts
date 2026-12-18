// Verificação periódica: lembretes antes da visita e alerta de atraso
import { prisma } from './prisma';
import { notifyAppointment } from './notify';
import { fmtTime } from './format';

export async function runReminders(now = new Date()) {
  let sent = 0;
  const companies = await prisma.company.findMany({ select: { id: true, reminderOffsets: true, timezone: true } });
  for (const c of companies) {
    const maxOffset = Math.max(0, ...c.reminderOffsets);
    const upcoming = await prisma.appointment.findMany({
      where: { companyId: c.id, status: { in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] }, startAt: { gt: now, lte: new Date(now.getTime() + maxOffset * 60000) } },
      select: { id: true, startAt: true, createdAt: true },
    });
    for (const a of upcoming) {
      const minutesLeft = (a.startAt.getTime() - now.getTime()) / 60000;
      // Escolhe o menor lembrete já alcançado (evita enviar todos de uma vez)
      const due = [...c.reminderOffsets].sort((x, y) => x - y).find((o) => minutesLeft <= o);
      if (due == null) continue;
      // Não lembra de algo que foi criado já dentro da janela do lembrete
      if ((a.startAt.getTime() - a.createdAt.getTime()) / 60000 < due) continue;
      const kind = `REMINDER_${due}`;
      const created = await prisma.reminderLog.create({ data: { appointmentId: a.id, kind } }).then(() => true).catch(() => false);
      if (created) {
        await notifyAppointment(a.id, 'REMINDER', { extra: `Começa às ${fmtTime(a.startAt, c.timezone)}` });
        sent++;
      }
    }
    // Atrasadas: horário de início passou e a visita não foi iniciada
    const late = await prisma.appointment.findMany({
      where: { companyId: c.id, status: { in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] }, startAt: { lt: new Date(now.getTime() - 5 * 60000), gt: new Date(now.getTime() - 24 * 3600000) } },
      select: { id: true },
    });
    for (const a of late) {
      const created = await prisma.reminderLog.create({ data: { appointmentId: a.id, kind: 'LATE' } }).then(() => true).catch(() => false);
      if (created) { await notifyAppointment(a.id, 'LATE'); sent++; }
    }
  }
  return sent;
}
