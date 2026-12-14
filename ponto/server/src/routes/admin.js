// Empresas (administrador geral), usuários e configurações da empresa.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { requireRole, requireCompany } from '../middleware/auth.js';
import { parse, bad, notFound, forbidden } from '../lib/http.js';
import { hashPassword, passwordPolicyError, randomToken } from '../lib/crypto.js';
import { audit } from '../lib/audit.js';
import { saveFile, readFile, sniffMime } from '../lib/storage.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1_000_000 } });

const cnpjOk = (v) => {
  const d = String(v).replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((acc, wi, i) => acc + Number(d[i]) * wi, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
};
export const tempPassword = () => `Pt${randomToken(6).replace(/[-_]/g, 'x')}9`;

// ============================================================ Empresas
const companySchema = z.object({
  name: z.string().min(2).max(160),
  cnpj: z.string().refine(cnpjOk, 'CNPJ inválido'),
  email: z.string().email().optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  timezone: z.string().max(60).optional(),
});

r.get('/companies', requireRole('superadmin'), async (_req, res) => {
  res.json(await many(`SELECT c.id, c.name, c.cnpj, c.email, c.phone, c.active, c.created_at, c.timezone,
    (SELECT count(*)::int FROM employees e WHERE e.company_id=c.id AND e.active) AS employees,
    (SELECT count(*)::int FROM locations l WHERE l.company_id=c.id AND l.active) AS locations
    FROM companies c ORDER BY c.name`));
});

r.post('/companies', requireRole('superadmin'), async (req, res) => {
  const body = parse(companySchema.extend({
    admin_name: z.string().min(2).max(120), admin_email: z.string().email(), admin_password: z.string().optional(),
  }), req.body);
  const password = body.admin_password || tempPassword();
  const pwErr = passwordPolicyError(password);
  if (pwErr) throw bad(pwErr);
  if (await one('SELECT 1 FROM users WHERE lower(email)=lower($1)', [body.admin_email])) throw bad('E-mail do administrador já cadastrado.');
  const hash = await hashPassword(password);
  const company = await tx(async (c) => {
    const co = (await c.query(
      'INSERT INTO companies(name,cnpj,email,phone,address,timezone) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [body.name, body.cnpj.replace(/\D/g, ''), body.email, body.phone, body.address, body.timezone || 'America/Sao_Paulo'])).rows[0];
    await c.query(`INSERT INTO users(company_id, role, name, email, password_hash, must_change_password) VALUES ($1,'company_admin',$2,$3,$4,$5)`,
      [co.id, body.admin_name, body.admin_email, hash, !body.admin_password]);
    await c.query(`INSERT INTO schedules(company_id,name,type,config) VALUES ($1,'Comercial (seg-sex 08-17)','weekly',$2)`,
      [co.id, JSON.stringify({ days: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, { start: '08:00', end: '17:00', break_start: '12:00', break_end: '13:00' }])) })]);
    await audit(req, { action: 'create', entity: 'company', entityId: co.id, after: co, companyId: co.id }, c);
    return co;
  });
  res.status(201).json({ company, temp_password: body.admin_password ? undefined : password });
});

r.put('/companies/:id', requireRole('superadmin'), async (req, res) => {
  const body = parse(companySchema.partial().extend({ active: z.boolean().optional() }), req.body);
  const before = await one('SELECT * FROM companies WHERE id=$1', [req.params.id]);
  if (!before) throw notFound();
  const after = await one(
    `UPDATE companies SET name=coalesce($2,name), cnpj=coalesce($3,cnpj), email=coalesce($4,email), phone=coalesce($5,phone),
       address=coalesce($6,address), timezone=coalesce($7,timezone), active=coalesce($8,active), updated_at=now() WHERE id=$1 RETURNING *`,
    [req.params.id, body.name, body.cnpj?.replace(/\D/g, ''), body.email, body.phone, body.address, body.timezone, body.active]);
  await audit(req, { action: 'update', entity: 'company', entityId: after.id, before, after, companyId: after.id });
  res.json(after);
});

// ============================================================ Usuários
r.get('/users', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  res.json(await many(
    `SELECT u.id, u.name, u.email, u.role, u.active, u.totp_enabled, u.last_login_at, u.locked_until, u.employee_id,
            u.kiosk_location_id, e.full_name AS employee_name, l.name AS kiosk_location
       FROM users u LEFT JOIN employees e ON e.id=u.employee_id LEFT JOIN locations l ON l.id=u.kiosk_location_id
      WHERE u.company_id=$1 ORDER BY u.role, u.name`, [req.companyId]));
});

const userSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  role: z.enum(['company_admin', 'manager', 'employee', 'kiosk']),
  employee_id: z.string().uuid().nullable().optional(),
  kiosk_location_id: z.string().uuid().nullable().optional(),
  password: z.string().optional(),
});

async function checkLinks(companyId, body) {
  if (body.employee_id && !(await one('SELECT 1 FROM employees WHERE id=$1 AND company_id=$2', [body.employee_id, companyId]))) throw bad('Funcionário inválido.');
  if (body.kiosk_location_id && !(await one('SELECT 1 FROM locations WHERE id=$1 AND company_id=$2', [body.kiosk_location_id, companyId]))) throw bad('Local inválido.');
  if (body.role === 'kiosk' && !body.kiosk_location_id) throw bad('Terminal de ponto (quiosque) precisa de um local vinculado.');
  if (['employee', 'manager'].includes(body.role) && !body.employee_id) throw bad('Vincule o usuário a um funcionário.');
}

r.post('/users', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const body = parse(userSchema, req.body);
  await checkLinks(req.companyId, body);
  if (await one('SELECT 1 FROM users WHERE lower(email)=lower($1)', [body.email])) throw bad('E-mail já cadastrado.');
  const password = body.password || tempPassword();
  const err = passwordPolicyError(password);
  if (err) throw bad(err);
  if (body.employee_id && await one('SELECT 1 FROM users WHERE employee_id=$1', [body.employee_id])) throw bad('Este funcionário já possui usuário.');
  const u = await one(
    `INSERT INTO users(company_id, role, name, email, password_hash, employee_id, kiosk_location_id, must_change_password)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, name, email, role, employee_id, kiosk_location_id, active`,
    [req.companyId, body.role, body.name, body.email, await hashPassword(password), body.employee_id || null, body.kiosk_location_id || null, !body.password]);
  await audit(req, { action: 'create', entity: 'user', entityId: u.id, after: u });
  res.status(201).json({ ...u, temp_password: body.password ? undefined : password });
});

r.put('/users/:id', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const body = parse(userSchema.partial().extend({ active: z.boolean().optional() }), req.body);
  const before = await one('SELECT id,name,email,role,active,employee_id,kiosk_location_id FROM users WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!before) throw notFound();
  if (before.id === req.user.id && (body.active === false || (body.role && body.role !== before.role))) throw bad('Você não pode desativar ou rebaixar o próprio usuário.');
  await checkLinks(req.companyId, { ...before, ...body });
  const after = await one(
    `UPDATE users SET name=coalesce($3,name), email=coalesce($4,email), role=coalesce($5,role), employee_id=$6, kiosk_location_id=$7,
        active=coalesce($8,active), updated_at=now() WHERE id=$1 AND company_id=$2
     RETURNING id,name,email,role,active,employee_id,kiosk_location_id`,
    [req.params.id, req.companyId, body.name, body.email, body.role,
      body.employee_id !== undefined ? body.employee_id : before.employee_id,
      body.kiosk_location_id !== undefined ? body.kiosk_location_id : before.kiosk_location_id, body.active]);
  if (body.active === false) await q('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [after.id]);
  await audit(req, { action: 'update', entity: 'user', entityId: after.id, before, after });
  res.json(after);
});

r.post('/users/:id/reset-password', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const u = await one('SELECT id FROM users WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!u) throw notFound();
  const password = tempPassword();
  await q('UPDATE users SET password_hash=$2, must_change_password=true, failed_logins=0, locked_until=NULL WHERE id=$1', [u.id, await hashPassword(password)]);
  await q('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [u.id]);
  await audit(req, { action: 'reset_password', entity: 'user', entityId: u.id });
  res.json({ temp_password: password });
});

r.post('/users/:id/reset-2fa', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const u = await one('SELECT id FROM users WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!u) throw notFound();
  await q('UPDATE users SET totp_enabled=false, totp_secret_enc=NULL WHERE id=$1', [u.id]);
  await audit(req, { action: 'reset_2fa', entity: 'user', entityId: u.id });
  res.json({ ok: true });
});

// ============================================================ Configurações da empresa
const settingsSchema = z.object({
  name: z.string().min(2).max(160),
  cnpj: z.string().refine(cnpjOk, 'CNPJ inválido'),
  address: z.string().max(300).nullable(),
  phone: z.string().max(30).nullable(),
  email: z.string().email().nullable().or(z.literal('')),
  timezone: z.string().refine((tz) => { try { Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }, 'Fuso inválido'),
  late_tolerance_min: z.number().int().min(0).max(60),
  entry_window_min: z.number().int().min(0).max(720),
  allow_multiple_shifts: z.boolean(),
  allow_punch_day_off: z.boolean(),
  overtime_rules: z.object({ weekday_pct: z.number().min(0).max(300), sunday_holiday_pct: z.number().min(0).max(300), max_daily_overtime_min: z.number().int().min(0).max(720) }),
  hour_bank_rules: z.object({ enabled: z.boolean(), expiration_months: z.number().int().min(1).max(24) }),
  manager_permissions: z.object({ approve_requests: z.boolean(), approve_documents: z.boolean(), view_reports: z.boolean(), view_evidence: z.boolean() }),
  notification_settings: z.record(z.string(), z.boolean()),
  face_threshold: z.number().min(0.3).max(0.6),
  max_gps_accuracy_m: z.number().int().min(10).max(1000),
  block_suspicious: z.boolean(),
  require_admin_2fa: z.boolean(),
  retention_evidence_days: z.number().int().min(30).max(3650),
  retention_attempts_days: z.number().int().min(30).max(3650),
  retention_logs_days: z.number().int().min(365).max(3650),
}).partial();

r.get('/settings', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const c = await one('SELECT * FROM companies WHERE id=$1', [req.companyId]);
  if (!c) throw notFound();
  res.json({ ...c, has_logo: !!c.logo_path });
});

r.put('/settings', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const body = parse(settingsSchema, req.body);
  if (body.cnpj) body.cnpj = body.cnpj.replace(/\D/g, '');
  const before = await one('SELECT * FROM companies WHERE id=$1', [req.companyId]);
  const keys = Object.keys(body);
  if (!keys.length) return res.json(before);
  const sets = keys.map((k, i) => `${k}=$${i + 2}`).join(', ');
  const vals = keys.map((k) => (typeof body[k] === 'object' && body[k] !== null ? JSON.stringify(body[k]) : body[k]));
  const after = await one(`UPDATE companies SET ${sets}, updated_at=now() WHERE id=$1 RETURNING *`, [req.companyId, ...vals]);
  await audit(req, { action: 'update_settings', entity: 'company', entityId: req.companyId, before, after });
  res.json(after);
});

r.post('/settings/logo', requireRole('superadmin', 'company_admin'), requireCompany, upload.single('file'), async (req, res) => {
  if (!req.file) throw bad('Envie uma imagem.');
  const mime = sniffMime(req.file.buffer);
  if (!mime?.startsWith('image/')) throw bad('Formato inválido. Use PNG, JPG ou WEBP.');
  const rel = await saveFile(req.companyId, 'logo', req.file.buffer, mime.split('/')[1]);
  await q('UPDATE companies SET logo_path=$2, updated_at=now() WHERE id=$1', [req.companyId, `${rel}|${mime}`]);
  await audit(req, { action: 'update_logo', entity: 'company', entityId: req.companyId });
  res.json({ ok: true });
});

r.get('/settings/logo', requireCompany, async (req, res) => {
  const c = await one('SELECT logo_path FROM companies WHERE id=$1', [req.companyId]);
  if (!c?.logo_path) throw notFound();
  const [rel, mime] = c.logo_path.split('|');
  const buf = await readFile(rel);
  if (!buf) throw notFound();
  res.set('Content-Type', mime).set('Cache-Control', 'private, max-age=300').send(buf);
});

export { forbidden };
export default r;
