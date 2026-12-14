import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

// datas (DATE) como string 'YYYY-MM-DD', bigint como número
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

const ssl = config.dbSsl === 'require' ? { rejectUnauthorized: true } : config.dbSsl === 'no-verify' ? { rejectUnauthorized: false } : undefined;

/** Schema dedicado: cada conexão nova define o search_path antes de ser entregue ao pool */
class SchemaClient extends pg.Client {
  connect(cb) {
    const p = super.connect().then(() => super.query(`SET search_path TO ${config.dbSchema}, public, extensions`)).then(() => undefined);
    if (cb) { p.then(() => cb(null), cb); return undefined; }
    return p;
  }
}
// Com DB_SSL definido, parâmetros ssl* da URL são ignorados (a URL teria precedência sobre a opção ssl)
const dbUrl = ssl ? config.databaseUrl.replace(/([?&])(sslmode|sslrootcert|sslcert|sslkey)=[^&]*&?/g, '$1').replace(/[?&]$/, '') : config.databaseUrl;
const makePool = (max) => new pg.Pool({ connectionString: dbUrl, max, ssl, ...(config.dbSchema ? { Client: SchemaClient } : {}) });

// Pool global (Node) ou, no modo por requisição (Cloudflare Workers), um pool curto por requisição
export const pool = config.perRequestDb ? null : makePool(config.dbPoolMax);
const requestPool = new AsyncLocalStorage();
const current = () => {
  const p = requestPool.getStore() || pool;
  if (!p) throw new Error('Sem conexão com o banco neste contexto');
  return p;
};

/** Executa fn com um pool próprio (encerrado ao final) quando DB_PER_REQUEST=true */
export async function withDb(fn) {
  if (!config.perRequestDb) return fn();
  const p = makePool(3);
  try { return await requestPool.run(p, fn); } finally { p.end().catch(() => {}); }
}

/** Middleware Express equivalente a withDb, encerrando o pool quando a resposta termina */
export function dbPerRequest(req, res, next) {
  if (!config.perRequestDb) return next();
  const p = makePool(3);
  let ended = false;
  const end = () => { if (!ended) { ended = true; p.end().catch(() => {}); } };
  res.on('finish', end);
  res.on('close', end);
  requestPool.run(p, next);
}

export const q = (text, params) => current().query(text, params);
export const one = async (text, params) => (await current().query(text, params)).rows[0] || null;
export const many = async (text, params) => (await current().query(text, params)).rows;

export async function tx(fn) {
  const client = await current().connect();
  try {
    await client.query('BEGIN');
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function migrate() {
  if (config.skipMigrations) return; // ex.: Workers, sem sistema de arquivos; migrações aplicadas à parte
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  if (config.dbSchema) await q(`CREATE SCHEMA IF NOT EXISTS ${config.dbSchema}`);
  await q('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
  const done = new Set((await q('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await tx(async (c) => {
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
    });
    console.log(`[migrate] aplicada ${f}`);
  }
}
