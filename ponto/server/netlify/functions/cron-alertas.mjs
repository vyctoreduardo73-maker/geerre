// Função agendada: Alertas de jornada a cada 5 minutos
import '../../src/platform-netlify.js';
import { withDb } from '../../src/db.js';
import { ensureSuperadmin } from '../../src/bootstrap.js';
import { journeyAlerts } from '../../src/jobs/scheduler.js';

export default async () => {
  await withDb(async () => {
    await ensureSuperadmin();
    await journeyAlerts();
  });
  return new Response('ok');
};

export const config = { schedule: '*/5 * * * *' };
