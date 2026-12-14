import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const isProd = env.NODE_ENV === 'production';

function key(name) {
  const v = (env[name] || '').trim();
  if (/^[0-9a-f]{64}$/i.test(v)) return Buffer.from(v, 'hex');
  // Qualquer outro valor aleatório longo (ex.: gerado pelo Render) vira uma chave de 256 bits via SHA-256
  if (v.length >= 32) return crypto.createHash('sha256').update(v).digest();
  if (isProd) throw new Error(`${name} deve ser definido em produção (64 caracteres hex ou valor aleatório com 32+ caracteres)`);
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
  // Cloudflare Workers: uma conexão por requisição (conexões não podem ser compartilhadas entre requisições)
  perRequestDb: env.DB_PER_REQUEST === 'true',
  skipMigrations: env.SKIP_MIGRATIONS === 'true',
  httpsRedirect: env.HTTPS_REDIRECT !== 'false',
  // Cabeçalho com o IP real do cliente definido pela plataforma (ex.: cf-connecting-ip no Cloudflare)
  clientIpHeader: (env.CLIENT_IP_HEADER || '').toLowerCase(),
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
