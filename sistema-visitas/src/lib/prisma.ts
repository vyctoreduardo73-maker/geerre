import { PrismaClient } from '@prisma/client';

// DATABASE_URL (padrão) ou o banco integrado do Netlify (NETLIFY_DB_URL)
function databaseUrl() {
  const url = process.env.DATABASE_URL || process.env.NETLIFY_DB_URL;
  if (!url) return undefined;
  // Conexões via pool em modo transação exigem pgbouncer=true no Prisma
  if (/-pooler\.|pooler\./.test(url) && !/pgbouncer=/.test(url)) return url + (url.includes('?') ? '&' : '?') + 'pgbouncer=true';
  return url;
}

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? new PrismaClient({ datasourceUrl: databaseUrl() });
if (process.env.NODE_ENV !== 'production') g.prisma = prisma;
