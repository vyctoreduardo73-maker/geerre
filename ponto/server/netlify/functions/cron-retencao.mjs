// Função agendada: Retenção LGPD diária às 03h UTC (00h de Brasília)
import '../../src/platform-netlify.js';
import { withDb } from '../../src/db.js';
import { ensureSuperadmin } from '../../src/bootstrap.js';
import { retention } from '../../src/jobs/scheduler.js';

export default async () => {
  await withDb(async () => {
    await ensureSuperadmin();
    await retention();
  });
  return new Response('ok');
};

export const config = { schedule: '0 3 * * *' };
