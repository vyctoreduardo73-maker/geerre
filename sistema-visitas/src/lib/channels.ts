// Canais externos de notificação: e-mail (SMTP) e WhatsApp (Meta Cloud API).
// Ficam inativos até que as variáveis de ambiente sejam preenchidas.
import nodemailer from 'nodemailer';
import { onlyDigits } from './validators';

export const emailConfigured = () => !!process.env.SMTP_HOST;
export const whatsappConfigured = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

export async function sendEmail(to: string, subject: string, text: string): Promise<'SENT' | 'FAILED' | 'SKIPPED'> {
  if (!emailConfigured() || !to) return 'SKIPPED';
  try {
    transporter ??= nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    await transporter.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, text });
    return 'SENT';
  } catch (e) {
    console.error('[email]', e);
    return 'FAILED';
  }
}

// Parâmetros de modelo não aceitam quebras de linha, tabulações nem mais de 4 espaços seguidos
const tplParam = (v: string) => v.replace(/[\n\t\r]+/g, ' ').replace(/ {4,}/g, '   ').slice(0, 1000);

/**
 * Envia mensagem pelo WhatsApp Cloud API.
 * - Com WHATSAPP_TEMPLATE definido: usa o modelo aprovado pela Meta (necessário para mensagens
 *   iniciadas pela empresa, como lembretes). O modelo deve ter 3 variáveis no corpo:
 *   {{1}} = título, {{2}} = detalhes da visita, {{3}} = link.
 * - Sem modelo: envia texto livre (só é entregue se o destinatário falou com a empresa nas últimas 24 h).
 */
export async function sendWhatsapp(phone: string | null | undefined, msg: { title: string; message: string; link: string }): Promise<'SENT' | 'FAILED' | 'SKIPPED'> {
  if (!whatsappConfigured() || !phone) return 'SKIPPED';
  let to = onlyDigits(phone);
  if (to.length <= 11) to = '55' + to;
  const template = process.env.WHATSAPP_TEMPLATE;
  const payload = template
    ? {
        messaging_product: 'whatsapp', to, type: 'template',
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' },
          components: [{ type: 'body', parameters: [msg.title, msg.message, msg.link].map((t) => ({ type: 'text', text: tplParam(t) })) }],
        },
      }
    : { messaging_product: 'whatsapp', to, type: 'text', text: { body: `*${msg.title}*\n${msg.message}\n${msg.link}` } };
  try {
    const r = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v21.0'}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) console.error('[whatsapp]', r.status, await r.text().catch(() => ''));
    return r.ok ? 'SENT' : 'FAILED';
  } catch (e) {
    console.error('[whatsapp]', e);
    return 'FAILED';
  }
}
