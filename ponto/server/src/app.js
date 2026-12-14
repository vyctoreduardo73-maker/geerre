import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { loadSession, requireAuth, csrfGuard } from './middleware/auth.js';
import { HttpError } from './lib/http.js';
import { dbPerRequest } from './db.js';
import { ensureSuperadmin } from './bootstrap.js';
import authRoutes from './routes/auth.js';
import { publicInvite, adminInvite } from './routes/invites.js';
import adminRoutes from './routes/admin.js';
import orgRoutes from './routes/org.js';
import employeeRoutes from './routes/employees.js';
import locationRoutes from './routes/locations.js';
import faceRoutes from './routes/face.js';
import punchRoutes from './routes/punches.js';
import timesheetRoutes from './routes/timesheet.js';
import requestRoutes from './routes/requests.js';
import reportRoutes from './routes/reports.js';
import miscRoutes from './routes/misc.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'", "'wasm-unsafe-eval'"],
        'img-src': ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
        'connect-src': ["'self'", 'https://nominatim.openstreetmap.org'],
        'media-src': ["'self'", 'blob:'],
        'worker-src': ["'self'", 'blob:'],
        'style-src': ["'self'", "'unsafe-inline'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  }));
  // câmera e geolocalização só para a própria origem
  app.use((_req, res, next) => { res.set('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()'); next(); });

  // IP real do cliente informado pela plataforma (ex.: Cloudflare)
  if (config.clientIpHeader) {
    app.use((req, _res, next) => {
      const ip = String(req.get(config.clientIpHeader) || '').split(',')[0].trim();
      if (ip) Object.defineProperty(req, 'ip', { value: ip, configurable: true });
      next();
    });
  }

  // HTTPS obrigatório em produção (atrás de proxy reverso). Desligável onde a plataforma já garante HTTPS.
  if (config.isProd && config.httpsRedirect) {
    app.use((req, res, next) => (req.secure || req.path === '/api/health' ? next() : res.redirect(301, `https://${req.get('host')}${req.originalUrl}`)));
  }

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.get('/api/time', (_req, res) => res.json({ now: new Date().toISOString() }));

  app.use('/api', dbPerRequest);
  if (config.perRequestDb) app.use('/api', async (_req, _res, next) => { await ensureSuperadmin(); next(); });
  app.use('/api', express.json({ limit: '2mb' }), cookieParser(), csrfGuard, loadSession);
  app.use('/api', rateLimit({ windowMs: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MIN || 600), standardHeaders: true, legacyHeaders: false, skip: () => process.env.NODE_ENV === 'test', validate: { creationStack: false } }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.use('/api/auth', authRoutes);
  app.use('/api/face', (req, res, next) => (req.path === '/consent/term' ? next() : requireAuth(req, res, next)), faceRoutes);
  app.use('/api/public/invite', publicInvite);
  app.use('/api', requireAuth);
  app.use('/api/admin/invite', adminInvite);
  app.use('/api/admin', adminRoutes);
  app.use('/api/org', orgRoutes);
  app.use('/api/employees', employeeRoutes);
  app.use('/api/locations', locationRoutes);
  app.use('/api/punch', punchRoutes);
  app.use('/api/timesheet', timesheetRoutes);
  app.use('/api/requests', requestRoutes);
  app.use('/api', reportRoutes);
  app.use('/api', miscRoutes);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Rota não encontrada.', 'NOT_FOUND')));

  // SPA (frontend compilado)
  if (fs.existsSync(config.webDist)) {
    app.use(express.static(config.webDist, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.includes('/assets/')) res.set('Cache-Control', 'public, max-age=31536000, immutable'); } }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
  }

  // tratamento de erros
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Conteúdo muito grande.', code: 'TOO_LARGE' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.', code: 'BAD_JSON' });
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Arquivo muito grande.', code: 'TOO_LARGE' });
    if (err.code === '22P02') return res.status(400).json({ error: 'Identificador inválido.', code: 'BAD_ID' });
    console.error('[erro]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Erro interno. Tente novamente.', code: 'INTERNAL' });
  });
  return app;
}
