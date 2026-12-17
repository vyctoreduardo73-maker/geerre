// Verifica lembretes e atrasos a cada 5 minutos (no Netlify não há processo contínuo no servidor)
import type { Config } from '@netlify/functions';

export default async () => {
  const base = process.env.URL || process.env.APP_URL;
  const res = await fetch(`${base}/api/cron/lembretes`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  console.log('lembretes', res.status, await res.text());
};

export const config: Config = { schedule: '*/5 * * * *' };
