import { createApp } from './app.js';
import { migrate } from './db.js';
import { ensureSuperadmin } from './bootstrap.js';
import { config } from './config.js';
import { startScheduler } from './jobs/scheduler.js';

await migrate();
await ensureSuperadmin();
const app = createApp();
app.listen(config.port, () => console.log(`[ponto] servidor em http://localhost:${config.port} (${config.isProd ? 'produção' : 'desenvolvimento'})`));
if (config.jobsEnabled) startScheduler();
