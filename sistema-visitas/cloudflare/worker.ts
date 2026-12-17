// Ponto de entrada na Cloudflare: o site (gerado pelo OpenNext) + o agendador de lembretes.
// @ts-expect-error -- arquivo gerado por `opennextjs-cloudflare build`
import handler from '../.open-next/worker.js';

type Env = { CRON_SECRET?: string; APP_URL?: string };
type Ctx = { waitUntil(p: Promise<unknown>): void };

export default {
  fetch: handler.fetch,
  // A cada 5 minutos (wrangler.jsonc → triggers.crons) verifica lembretes e atrasos
  async scheduled(_event: unknown, env: Env, ctx: Ctx) {
    const base = env.APP_URL || 'https://iag-visitas.workers.dev';
    const req = new Request(`${base}/api/cron/lembretes`, { headers: { Authorization: `Bearer ${env.CRON_SECRET ?? ''}` } });
    ctx.waitUntil(handler.fetch(req, env, ctx).then(async (r: Response) => console.log('lembretes', r.status, await r.text())));
  },
};
