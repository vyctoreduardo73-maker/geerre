// Função agendada: Alertas de banco de horas às segundas, 11h UTC (08h de Brasília)
import '../../src/platform-netlify.js';
import { withDb } from '../../src/db.js';
import { ensureSuperadmin } from '../../src/bootstrap.js';
import { hourBankAlerts } from '../../src/jobs/scheduler.js';

export default async () => {
  await withDb(async () => {
    await ensureSuperadmin();
    await hourBankAlerts();
  });
  return new Response('ok');
};

export const config = { schedule: '0 11 * * 1' };
