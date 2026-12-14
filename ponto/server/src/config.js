import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const isProd = env.NODE_ENV === 'production';

function key(name) {
  const v = env[name];
  if (v && /^[0-9a-f]{64}$/i.test(v)) return Buffer.from(v, 'hex');
  // Também aceita 32 bytes em base64 (ex.: valor gerado automaticamente pelo Render)
  if (v && /^[A-Za-z0-9+/_-]{43}=?$/.test(v)) { const b = Buffer.from(v.replace(/-/g, '+').replace(/_/g, '/'), 'base64'); if (b.length === 32) return b; }
  if (isProd) throw new Error(`${name} deve ser definido (64 caracteres hex ou 32 bytes em base64) em produção`);
  // Desenvolvimento/testes: chave derivada determinística (NUNCA usar em produção)
  return crypto.createHash('sha256').update(`dev-${name}`).digest();
}

export const config = {
  isProd,
  port: Number(env.PORT || 3000),
  databaseUrl: env.DATABASE_URL || 'postgres://ponto:ponto@localhost:5432/ponto',
  // Schema do PostgreSQL (ex.: "ponto" para isolar o sistema dentro de um projeto Supabase já existente)
  dbSchema: env.DB_SCHEMA && /^[a-z_][a-z0-9_]{0,62}$/.test(env.DB_SCHEMA) ? env.DB_SCHEMA : null,
  // SSL com o banco: "require" (verifica certificado), "no-verify" (criptografa sem verificar a cadeia) ou vazio
  dbSsl: env.DB_SSL || '',
  dbPoolMax: Number(env.DB_POOL_MAX || 20),
  // Onde guardar evidências/atestados/logotipos (sempre criptografados): "disk" ou "db" (servidor sem disco persistente)
  storageDriver: env.STORAGE_DRIVER === 'db' ? 'db' : 'disk',
  backupEnabled: env.BACKUP_ENABLED !== 'false',
  dataDir: path.resolve(root, env.DATA_DIR || 'data'),
  webDist: path.resolve(root, '../web/dist'),
  biometricKey: key('BIOMETRIC_KEY'),      // AES-256 para templates faciais e evidências
  appKey: key('APP_KEY'),                  // AES-256 para segredos TOTP
  sessionIdleMin: Number(env.SESSION_IDLE_MIN || 30),
  sessionMaxHours: Number(env.SESSION_MAX_HOURS || 12),
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProd,
  // Número de saltos de proxy (ex.: "1" atrás do Caddy) ou lista de IPs/sub-redes; "false" desativa
  trustProxy: env.TRUST_PROXY == null || env.TRUST_PROXY === '' ? (isProd ? 1 : false)
    : /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY)
      : env.TRUST_PROXY === 'true' ? true : env.TRUST_PROXY === 'false' ? false : env.TRUST_PROXY,
  jobsEnabled: env.JOBS_ENABLED !== 'false',
  backupDir: path.resolve(root, env.BACKUP_DIR || 'backups'),
  backupRetentionDays: Number(env.BACKUP_RETENTION_DAYS || 30),
  backupHourUtc: Number(env.BACKUP_HOUR_UTC || 6),
  loginMaxAttempts: 5,
  lockMinutes: 15,
  consentTermVersion: '1.0',
  enforceAdmin2fa: env.ENFORCE_ADMIN_2FA !== 'false',
};
