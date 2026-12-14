import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import QRCode from 'qrcode';
import { z } from 'zod';
import { one, q, many } from '../db.js';
import { config } from '../config.js';
import {
  verifyPassword, hashPassword, passwordPolicyError, generateTotpSecret, verifyTotp,
  encryptString, decryptString,
} from '../lib/crypto.js';
import { createSession, destroySession, requireAuth } from '../middleware/auth.js';
import { HttpError, parse, bad } from '../lib/http.js';
import { accessLog, audit } from '../lib/audit.js';

const r = Router();

// Criado no primeiro uso (o Cloudflare Workers não permite timers no carregamento do módulo)
let _loginLimiter;
const loginLimiter = (req, res, next) => (_loginLimiter ||= rateLimit({
  windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
  // Por IP + e-mail: atrás de proxies que agrupam IPs, um funcionário não bloqueia os demais
  keyGenerator: (req) => `${ipKeyGenerator(req.ip || '')}|${String(req.body?.email || '').toLowerCase().slice(0, 120)}`,
  message: { error: 'Muitas tentativas de login. Aguarde alguns minutos.', code: 'RATE_LIMIT' },
  skip: () => process.env.NODE_ENV === 'test',
  validate: { creationStack: false },
}))(req, res, next);

const ADMIN_ROLES = ['superadmin', 'company_admin'];

async function needs2faSetup(user) {
  if (!ADMIN_ROLES.includes(user.role) || user.totp_enabled || !config.enforceAdmin2fa) return false;
  if (user.role === 'superadmin') return true;
  const c = await one('SELECT require_admin_2fa FROM companies WHERE id=$1', [user.company_id]);
  return c?.require_admin_2fa !== false;
}

r.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }), req.body);
  const user = await one('SELECT * FROM users WHERE lower(email)=lower($1)', [email]);
  const generic = new HttpError(401, 'E-mail ou senha inválidos.', 'INVALID_CREDENTIALS');
  if (!user) {
    await verifyPassword(password, 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86)).catch(() => {}); // tempo constante
    await accessLog(req, { email, event: 'login', success: false });
    throw generic;
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    await accessLog(req, { userId: user.id, companyId: user.company_id, email, event: 'login_locked', success: false });
    throw new HttpError(423, 'Conta temporariamente bloqueada por excesso de tentativas. Tente novamente mais tarde.', 'LOCKED');
  }
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok || !user.active) {
    const fails = user.failed_logins + 1;
    const lock = fails >= config.loginMaxAttempts ? new Date(Date.now() + config.lockMinutes * 60_000) : null;
    await q('UPDATE users SET failed_logins=$2, locked_until=$3 WHERE id=$1', [user.id, lock ? 0 : fails, lock]);
    await accessLog(req, { userId: user.id, companyId: user.company_id, email, event: lock ? 'login_lockout' : 'login', success: false });
    throw generic;
  }
  if (user.company_id) {
    const c = await one('SELECT active FROM companies WHERE id=$1', [user.company_id]);
    if (!c?.active) throw new HttpError(403, 'Empresa inativa. Contate o administrador.', 'COMPANY_INACTIVE');
  }
  await q('UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1', [user.id]);

  let stage = 'full';
  if (ADMIN_ROLES.includes(user.role) && user.totp_enabled) stage = 'mfa';
  else if (await needs2faSetup(user)) stage = 'mfa_setup';
  await createSession(res, req, user, stage);
  if (stage === 'full') await q('UPDATE users SET last_login_at=now() WHERE id=$1', [user.id]);
  await accessLog(req, { userId: user.id, companyId: user.company_id, email, event: stage === 'full' ? 'login' : `login_${stage}`, success: true });
  res.json({ stage });
});

r.post('/mfa/verify', async (req, res) => {
  if (!req.user || req.session.stage !== 'mfa') throw new HttpError(401, 'Sessão inválida.', 'UNAUTHENTICATED');
  const { code } = parse(z.object({ code: z.string() }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  const ok = u.totp_secret_enc && verifyTotp(decryptString(u.totp_secret_enc, config.appKey), code.trim());
  if (!ok) {
    await accessLog(req, { userId: u.id, companyId: u.company_id, email: u.email, event: 'mfa_verify', success: false });
    throw new HttpError(401, 'Código de verificação inválido.', 'MFA_INVALID');
  }
  await destroySession(req, res);
  await createSession(res, req, u, 'full'); // rotação do identificador de sessão
  await q('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
  await accessLog(req, { userId: u.id, companyId: u.company_id, email: u.email, event: 'mfa_verify', success: true });
  res.json({ stage: 'full' });
});

r.post('/mfa/setup', async (req, res) => {
  if (!req.user || !['full', 'mfa_setup'].includes(req.session.stage)) throw new HttpError(401, 'Não autenticado.', 'UNAUTHENTICATED');
  const secret = generateTotpSecret();
  await q('UPDATE users SET totp_secret_enc=$2 WHERE id=$1 AND NOT totp_enabled', [req.user.id, encryptString(secret, config.appKey)]);
  const label = encodeURIComponent(`Ponto Facial:${req.user.email}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=Ponto%20Facial&algorithm=SHA1&digits=6&period=30`;
  res.json({ secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
});

r.post('/mfa/enable', async (req, res) => {
  if (!req.user || !['full', 'mfa_setup'].includes(req.session.stage)) throw new HttpError(401, 'Não autenticado.', 'UNAUTHENTICATED');
  const { code } = parse(z.object({ code: z.string() }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  if (!u.totp_secret_enc || !verifyTotp(decryptString(u.totp_secret_enc, config.appKey), code.trim())) {
    throw new HttpError(400, 'Código inválido. Confira o horário do seu celular e tente novamente.', 'MFA_INVALID');
  }
  await q('UPDATE users SET totp_enabled=true WHERE id=$1', [u.id]);
  await audit(req, { action: 'mfa_enabled', entity: 'user', entityId: u.id, companyId: u.company_id });
  if (req.session.stage === 'mfa_setup') {
    await destroySession(req, res);
    await createSession(res, req, u, 'full');
    await q('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
  }
  res.json({ ok: true });
});

r.post('/mfa/disable', requireAuth, async (req, res) => {
  const { password } = parse(z.object({ password: z.string() }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  if (!(await verifyPassword(password, u.password_hash))) throw bad('Senha incorreta.', 'INVALID_PASSWORD');
  if (await needs2faSetup({ ...u, totp_enabled: false })) throw bad('A política da empresa exige 2FA para administradores.', 'MFA_REQUIRED_POLICY');
  await q('UPDATE users SET totp_enabled=false, totp_secret_enc=NULL WHERE id=$1', [u.id]);
  await audit(req, { action: 'mfa_disabled', entity: 'user', entityId: u.id, companyId: u.company_id });
  res.json({ ok: true });
});

r.post('/logout', async (req, res) => {
  if (req.user) await accessLog(req, { userId: req.user.id, companyId: req.user.company_id, email: req.user.email, event: 'logout', success: true });
  await destroySession(req, res);
  res.json({ ok: true });
});

r.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const u = req.user;
  let employee = null;
  if (u.employee_id) {
    employee = await one(
      `SELECT e.id, e.full_name, e.registration, e.position, e.face_enrolled_at, e.schedule_id, e.photo_path IS NOT NULL AS has_photo,
              d.name AS department, b.name AS branch
         FROM employees e LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN branches b ON b.id=e.branch_id
        WHERE e.id=$1`, [u.employee_id]);
  }
  let company = null;
  if (req.companyId) company = await one('SELECT id, name, timezone, logo_path IS NOT NULL AS has_logo, manager_permissions FROM companies WHERE id=$1', [req.companyId]);
  const unread = req.session.stage === 'full'
    ? (await one('SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL', [u.id])).n : 0;
  res.json({ user: { ...u }, stage: req.session.stage, employee, company, unread, serverTime: new Date().toISOString() });
});

r.post('/password', requireAuth, async (req, res) => {
  const { current, next } = parse(z.object({ current: z.string(), next: z.string() }), req.body);
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  if (!(await verifyPassword(current, u.password_hash))) throw bad('Senha atual incorreta.', 'INVALID_PASSWORD');
  const err = passwordPolicyError(next);
  if (err) throw bad(err, 'WEAK_PASSWORD');
  await q('UPDATE users SET password_hash=$2, must_change_password=false, updated_at=now() WHERE id=$1', [u.id, await hashPassword(next)]);
  // encerra as outras sessões
  await q('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL', [u.id, req.session.id]);
  await audit(req, { action: 'password_changed', entity: 'user', entityId: u.id, companyId: u.company_id });
  res.json({ ok: true });
});

r.get('/sessions', requireAuth, async (req, res) => {
  const rows = await many(
    `SELECT id, ip, user_agent, created_at, last_seen_at, (id=$2) AS current FROM sessions
      WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() AND stage='full' ORDER BY last_seen_at DESC`,
    [req.user.id, req.session.id]);
  res.json(rows);
});

r.delete('/sessions/:id', requireAuth, async (req, res) => {
  await q('UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

export default r;
