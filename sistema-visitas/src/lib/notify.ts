// Criação de notificações internas + envio opcional por e-mail/WhatsApp
import { prisma } from './prisma';
import { sendEmail, sendWhatsapp } from './channels';
import { sendPush } from './push';
import { fmtDateTime } from './format';

export type NotifyType = 'NEW' | 'UPDATED' | 'RESCHEDULED' | 'CANCELED' | 'REMINDER' | 'LATE' | 'COMPLETED' | 'NOT_DONE' | 'RESCHEDULE_REQUEST' | 'STARTED';

// Quem recebe cada tipo: funcionário responsável e/ou equipe administrativa
const TO_EMPLOYEE: NotifyType[] = ['NEW', 'UPDATED', 'RESCHEDULED', 'CANCELED', 'REMINDER', 'LATE'];
const TO_STAFF: NotifyType[] = ['LATE', 'COMPLETED', 'NOT_DONE', 'RESCHEDULE_REQUEST', 'STARTED'];

const TITLES: Record<NotifyType, string> = {
  NEW: 'Nova visita agendada',
  UPDATED: 'Visita alterada',
  RESCHEDULED: 'Visita reagendada',
  CANCELED: 'Visita cancelada',
  REMINDER: 'Lembrete de visita',
  LATE: 'Visita atrasada',
  COMPLETED: 'Visita concluída',
  NOT_DONE: 'Visita não realizada',
  RESCHEDULE_REQUEST: 'Solicitação de reagendamento',
  STARTED: 'Visita iniciada',
};

export async function notifyAppointment(appointmentId: string, type: NotifyType, opts: { actorId?: string; extra?: string } = {}) {
  try {
    const a = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { client: true, employee: { include: { user: true } }, company: true },
    });
    if (!a) return;
    const recipients = new Map<string, { id: string; email: string; phone?: string | null }>();
    if (TO_EMPLOYEE.includes(type) && a.employee.user?.active) {
      recipients.set(a.employee.user.id, { id: a.employee.user.id, email: a.employee.user.email, phone: a.employee.phone });
    }
    if (TO_STAFF.includes(type)) {
      const staff = await prisma.user.findMany({ where: { companyId: a.companyId, active: true, role: { in: ['ADMIN', 'MANAGER'] } }, include: { employee: true } });
      for (const s of staff) recipients.set(s.id, { id: s.id, email: s.email, phone: s.employee?.phone });
    }
    if (opts.actorId && type !== 'REMINDER') recipients.delete(opts.actorId);
    if (!recipients.size) return;

    const title = TITLES[type];
    const message = `#${a.code} • ${a.client.name} • ${fmtDateTime(a.startAt, a.company.timezone)} • ${a.type} • Responsável: ${a.employee.name}${opts.extra ? ` • ${opts.extra}` : ''}`;
    const link = `${process.env.APP_URL || ''}/visitas/${a.id}`;

    for (const r of recipients.values()) {
      const n = await prisma.notification.create({ data: { companyId: a.companyId, userId: r.id, appointmentId: a.id, type, title, message } });
      // Envio externo em segundo plano
      void sendPush(r.id, { title, body: message, url: `/visitas/${a.id}`, tag: `${type}-${a.id}` }).catch(() => {});
      void (async () => {
        const emailStatus = a.company.notifyEmail ? await sendEmail(r.email, `${title} - ${a.company.name}`, `${message}\n\nAcesse: ${link}`) : 'SKIPPED';
        const whatsappStatus = a.company.notifyWhatsapp ? await sendWhatsapp(r.phone, { title: `${title} - ${a.company.name}`, message, link }) : 'SKIPPED';
        await prisma.notification.update({ where: { id: n.id }, data: { emailStatus, whatsappStatus } }).catch(() => {});
      })();
    }
  } catch (e) {
    console.error('[notify]', e);
  }
}
