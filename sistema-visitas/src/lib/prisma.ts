import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

// DATABASE_URL (padrão) ou o banco integrado do Netlify (NETLIFY_DB_URL)
function databaseUrl() {
  const url = process.env.DATABASE_URL || process.env.NETLIFY_DB_URL;
  if (!url) return undefined;
  // Conexões via pool em modo transação exigem pgbouncer=true no Prisma
  if (/-pooler\.|pooler\./.test(url) && !/pgbouncer=/.test(url)) return url + (url.includes('?') ? '&' : '?') + 'pgbouncer=true';
  return url;
}

// Na Cloudflare (Workers) uma conexão aberta numa requisição não pode ser usada em outra:
// cada requisição recebe seu próprio cliente, ligado ao banco pelo driver `pg`.
const onWorkers = typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';

function workersClient() {
  const url = process.env.DATABASE_URL || process.env.NETLIFY_DB_URL;
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }) });
}

const perRequest = new WeakMap<object, PrismaClient>();
let fallback: PrismaClient | undefined;

function current(): PrismaClient {
  if (!onWorkers) {
    const g = globalThis as unknown as { prisma?: PrismaClient };
    g.prisma ??= new PrismaClient({ datasourceUrl: databaseUrl() });
    return g.prisma;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getCloudflareContext } = require('@opennextjs/cloudflare') as typeof import('@opennextjs/cloudflare');
  let key: object | undefined;
  try { key = getCloudflareContext().ctx as object; } catch { key = undefined; }
  if (!key) return (fallback ??= workersClient());
  let c = perRequest.get(key);
  if (!c) { c = workersClient(); perRequest.set(key, c); }
  return c;
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const c = current();
    const v = Reflect.get(c, prop, c);
    return typeof v === 'function' ? v.bind(c) : v;
  },
});
