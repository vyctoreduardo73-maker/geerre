import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { pushConfigured, sendPush } from '@/lib/push';

// Chave pública para o navegador se inscrever
export const GET = route(async () => {
  const u = await requireUser();
  const count = await prisma.pushSubscription.count({ where: { userId: u.id } });
  return { enabled: pushConfigured(), publicKey: process.env.VAPID_PUBLIC_KEY ?? null, devices: count };
});

const sub = z.object({ endpoint: z.url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });

// Inscreve este aparelho (ou envia um teste com { test: true })
export const POST = route(async (req) => {
  const u = await requireUser();
  const data = await body(req);
  if (data?.test) {
    const n = await sendPush(u.id, { title: 'Notificações ativadas', body: 'Você receberá avisos das visitas neste aparelho.', url: '/notificacoes', tag: 'teste' });
    return { ok: true, sent: n };
  }
  if (!pushConfigured()) throw new ApiError(400, 'Notificações push não estão configuradas no servidor.');
  const s = sub.parse(data);
  if (!/^https:\/\//.test(s.endpoint)) throw new ApiError(400, 'Endereço de inscrição inválido.');
  await prisma.pushSubscription.upsert({
    where: { endpoint: s.endpoint },
    create: { userId: u.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, userAgent: req.headers.get('user-agent')?.slice(0, 300) },
    update: { userId: u.id, p256dh: s.keys.p256dh, auth: s.keys.auth },
  });
  return { ok: true };
});

export const DELETE = route(async (req) => {
  const u = await requireUser();
  const { endpoint } = z.object({ endpoint: z.string() }).parse(await body(req));
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: u.id } });
  return { ok: true };
});
