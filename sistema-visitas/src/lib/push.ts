// Notificações push (Web Push / VAPID). Ativas quando VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY estão definidas.
// Gere as chaves com: npx web-push generate-vapid-keys
import * as webpush from 'web-push';
import { prisma } from './prisma';

export const pushConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
let ready = false;
function setup() {
  if (ready || !pushConfigured()) return;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${process.env.SMTP_FROM?.match(/<(.+)>/)?.[1] ?? 'admin@example.com'}`, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  ready = true;
}

export async function sendPush(userId: string, payload: { title: string; body: string; url: string; tag?: string }) {
  if (!pushConfigured()) return 0;
  try { setup(); } catch (e) { console.error('[push] configuração inválida', e); return 0; }
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 24 * 3600, urgency: 'high' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // Inscrição expirada ou cancelada no aparelho: remove
      if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
      else console.error('[push]', code ?? e);
    }
  }));
  return sent;
}
