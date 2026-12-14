// Configuração padrão para a Netlify (Functions). Deve ser importado ANTES do restante do app.
// Variáveis definidas no painel da Netlify têm prioridade sobre estes valores.
// Segredos (DATABASE_URL, BIOMETRIC_KEY, APP_KEY, SUPERADMIN_*) NUNCA ficam aqui: vão no painel.
const defaults = {
  NODE_ENV: 'production',
  DB_SCHEMA: 'ponto',
  DB_SSL: 'no-verify',
  DB_PER_REQUEST: 'true',
  SKIP_MIGRATIONS: 'true',
  STORAGE_DRIVER: 'db',
  BACKUP_ENABLED: 'false',
  JOBS_ENABLED: 'false',
  HTTPS_REDIRECT: 'false',
  CLIENT_IP_HEADER: 'x-nf-client-connection-ip',
  ENFORCE_ADMIN_2FA: 'false', // 2FA opcional (pode ser ativado em "Meu perfil e segurança")
  MAX_UPLOAD_BYTES: '4000000',
  RATE_LIMIT_PER_MIN: '1500',
};
for (const [k, v] of Object.entries(defaults)) if (!process.env[k]) process.env[k] = v;
