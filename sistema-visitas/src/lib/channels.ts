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

export async function sendWhatsapp(phone: string | null | undefined, text: string): Promise<'SENT' | 'FAILED' | 'SKIPPED'> {
  if (!whatsappConfigured() || !phone) return 'SKIPPED';
  let to = onlyDigits(phone);
  if (to.length <= 11) to = '55' + to;
  try {
    const r = await fetch(`https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } }),
    });
    return r.ok ? 'SENT' : 'FAILED';
  } catch (e) {
    console.error('[whatsapp]', e);
    return 'FAILED';
  }
}
