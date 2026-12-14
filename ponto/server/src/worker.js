// Ponto de entrada para Cloudflare Workers (nodejs_compat).
// O app Express roda sobre o servidor http do runtime; tarefas agendadas usam Cron Triggers.
import { httpServerHandler } from 'cloudflare:node';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { withDb } from './db.js';
import { ensureSuperadmin } from './bootstrap.js';
import { journeyAlerts, retention, hourBankAlerts } from './jobs/scheduler.js';

const PORT = 8080;
// O app é criado na primeira requisição: o Workers não permite timers/aleatoriedade no escopo global
let app;
createServer((req, res) => { app ||= createApp(); app(req, res); }).listen(PORT);
const handler = httpServerHandler({ port: PORT });

export default {
  fetch: handler.fetch,
  async scheduled(event, _env, ctx) {
    ctx.waitUntil(withDb(async () => {
      await ensureSuperadmin();
      if (event.cron === '*/5 * * * *') await journeyAlerts();
      if (event.cron === '0 3 * * *') await retention();
      if (event.cron === '0 11 * * 1') await hourBankAlerts();
    }).catch((e) => console.error('[cron]', event.cron, e)));
  },
};
