import pg from 'pg';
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
export const pool = new pg.Pool({ connectionString: dbUrl, max: config.dbPoolMax, ssl, ...(config.dbSchema ? { Client: SchemaClient } : {}) });

export const q = (text, params) => pool.query(text, params);
export const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;
export const many = async (text, params) => (await pool.query(text, params)).rows;

export async function tx(fn) {
  const client = await pool.connect();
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
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  if (config.dbSchema) await pool.query(`CREATE SCHEMA IF NOT EXISTS ${config.dbSchema}`);
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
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
