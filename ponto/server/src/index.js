import { createApp } from './app.js';
import { migrate, one } from './db.js';
import { config } from './config.js';
import { startScheduler } from './jobs/scheduler.js';

await migrate();
// Primeiro acesso em servidores sem terminal: cria o administrador geral a partir de SUPERADMIN_EMAIL/SUPERADMIN_PASSWORD
if (process.env.SUPERADMIN_EMAIL && process.env.SUPERADMIN_PASSWORD && !(await one("SELECT 1 FROM users WHERE role='superadmin' LIMIT 1"))) {
  const { seed } = await import('./seed.js');
  await seed({});
}
const app = createApp();
app.listen(config.port, () => console.log(`[ponto] servidor em http://localhost:${config.port} (${config.isProd ? 'produção' : 'desenvolvimento'})`));
if (config.jobsEnabled) startScheduler();
