// Notificações, auditoria, registros de acesso, segurança e LGPD.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, q } from '../db.js';
import { requireCompany, requireRole, employeeScope } from '../middleware/auth.js';
import { parse, bad } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { config } from '../config.js';

const r = Router();

// ================================================================ Notificações
r.get('/notifications', async (req, res) => {
  const rows = await many(`SELECT id, type, severity, title, message, link, read_at, created_at FROM notifications WHERE user_id=$1
     ${req.query.unread === 'true' ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT 200`, [req.user.id]);
  const unread = (await one('SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL', [req.user.id])).n;
  res.json({ items: rows, unread });
});
r.post('/notifications/read', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string().uuid()).optional() }), req.body);
  if (ids?.length) await q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND id = ANY($2::uuid[]) AND read_at IS NULL', [req.user.id, ids]);
  else await q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
});

// ================================================================ Auditoria e acessos
r.get('/audit', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const params = [req.companyId];
  let where = 'company_id=$1';
  if (req.query.entity) { params.push(req.query.entity); where += ` AND entity=$${params.length}`; }
  if (req.query.search) { params.push(`%${req.query.search}%`); where += ` AND (action ILIKE $${params.length} OR user_name ILIKE $${params.length} OR entity_id ILIKE $${params.length})`; }
  res.json(await many(`SELECT * FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT 300`, params));
});

r.get('/access-logs', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  res.json(await many(`SELECT a.*, u.name FROM access_logs a LEFT JOIN users u ON u.id=a.user_id WHERE a.company_id=$1 OR (a.company_id IS NULL AND $2)
     ORDER BY a.id DESC LIMIT 300`, [req.companyId, req.user.role === 'superadmin']));
});

/** Tentativas bloqueadas e registros suspeitos */
r.get('/security/attempts', requireRole('superadmin', 'company_admin', 'manager'), requireCompany, async (req, res) => {
  const scope = employeeScope(req, 'e', 2);
  res.json(await many(`SELECT a.id, a.reason_code, a.message, a.lat, a.lng, a.accuracy_m, a.distance_m, a.face_distance, a.suspicious, a.details, a.ip, a.created_at,
      e.full_name, l.name AS location FROM punch_attempts a LEFT JOIN employees e ON e.id=a.employee_id LEFT JOIN locations l ON l.id=a.location_id
     WHERE a.company_id=$1 AND (e.id IS NULL OR ${scope.sql}) ORDER BY a.created_at DESC LIMIT 300`, [req.companyId, ...scope.params]));
});
r.get('/security/suspicious', requireRole('superadmin', 'company_admin', 'manager'), requireCompany, async (req, res) => {
  const scope = employeeScope(req, 'e', 2);
  res.json(await many(`SELECT p.id, p.type, p.punched_at, p.location_name, p.lat, p.lng, p.accuracy_m, p.distance_m, p.suspicion_reasons, p.protocol, e.full_name
     FROM punches p JOIN employees e ON e.id=p.employee_id WHERE p.company_id=$1 AND p.suspicious AND ${scope.sql} ORDER BY p.punched_at DESC LIMIT 300`, [req.companyId, ...scope.params]));
});

/** Verificação de integridade da cadeia de hashes dos registros */
r.get('/security/integrity', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const { sha256 } = await import('../lib/crypto.js');
  const rows = await many('SELECT * FROM punches WHERE company_id=$1 ORDER BY nsr', [req.companyId]);
  let prev = '0'.repeat(64); const broken = [];
  for (const p of rows) {
    const payload = p.source === 'adjustment'
      ? [prev, p.company_id, p.employee_id, p.nsr, p.type, new Date(p.punched_at).toISOString(), 'adjustment', p.adjustment_request_id]
      : [prev, p.company_id, p.employee_id, p.nsr, p.type, new Date(p.punched_at).toISOString(), p.lat, p.lng];
    if (p.prev_hash !== prev || sha256(payload.join('|')) !== p.hash) broken.push({ nsr: p.nsr, protocol: p.protocol });
    prev = p.hash;
  }
  res.json({ total: rows.length, ok: broken.length === 0, broken: broken.slice(0, 50) });
});

// ================================================================ LGPD
r.get('/privacy/policy', (_req, res) => res.json({ version: '1.0', retention: 'Definida por empresa (configurações)', dpo: 'Canal informado pela empresa controladora' }));

/** Exportação dos dados pessoais do titular (portabilidade / acesso — LGPD art. 18) */
r.get('/privacy/my-data', requireCompany, async (req, res) => {
  const empId = req.user.employee_id;
  const user = await one('SELECT id, name, email, role, created_at, last_login_at, totp_enabled FROM users WHERE id=$1', [req.user.id]);
  const data = { generated_at: new Date().toISOString(), user };
  if (empId) {
    Object.assign(data, {
      employee: await one('SELECT id, full_name, cpf, registration, email, phone, position, admission_date, created_at FROM employees WHERE id=$1', [empId]),
      biometric: {
        consents: await many('SELECT term_version, accepted_at, revoked_at, ip FROM biometric_consents WHERE employee_id=$1', [empId]),
        templates: (await one('SELECT count(*)::int AS n FROM face_templates WHERE employee_id=$1 AND active', [empId])).n,
        note: 'Os templates biométricos são armazenados criptografados e não são exportados por segurança; podem ser eliminados mediante revogação do consentimento.',
      },
      punches: await many('SELECT protocol, type, punched_at, work_date, location_name, lat, lng, accuracy_m, distance_m, source, ip FROM punches WHERE employee_id=$1 ORDER BY punched_at', [empId]),
      attempts: await many('SELECT reason_code, message, created_at, lat, lng, ip FROM punch_attempts WHERE employee_id=$1 ORDER BY created_at', [empId]),
      requests: await many('SELECT work_date, category, reason, status, created_at FROM adjustment_requests WHERE employee_id=$1', [empId]),
      documents: await many('SELECT kind, title, status, date_from, date_to, created_at FROM documents WHERE employee_id=$1', [empId]),
      signatures: await many('SELECT month, data_hash, signed_at FROM timesheet_signatures WHERE employee_id=$1', [empId]),
    });
  }
  data.access_logs = await many('SELECT event, success, ip, created_at FROM access_logs WHERE user_id=$1 ORDER BY id DESC LIMIT 500', [req.user.id]);
  await audit(req, { action: 'lgpd_data_export', entity: 'user', entityId: req.user.id });
  res.set('Content-Disposition', 'attachment; filename="meus-dados.json"').json(data);
});

/** Anonimização de ex-funcionário (após prazos legais de guarda) */
r.post('/privacy/anonymize/:employeeId', requireRole('superadmin', 'company_admin'), requireCompany, async (req, res) => {
  const { confirm } = parse(z.object({ confirm: z.literal('ANONIMIZAR') }), req.body);
  const e = await one('SELECT * FROM employees WHERE id=$1 AND company_id=$2', [req.params.employeeId, req.companyId]);
  if (!e) throw bad('Funcionário inválido.');
  if (e.active) throw bad('Desative o funcionário antes de anonimizar.');
  await q('DELETE FROM face_templates WHERE employee_id=$1', [e.id]);
  await q('UPDATE biometric_consents SET revoked_at=coalesce(revoked_at, now()) WHERE employee_id=$1', [e.id]);
  await q(`UPDATE employees SET full_name=$2, cpf=$3, email=NULL, phone=NULL, photo_path=NULL, face_enrolled_at=NULL, updated_at=now() WHERE id=$1`,
    [e.id, `Anonimizado ${e.registration}`, `ANON${e.id.slice(0, 7)}`]);
  await q("UPDATE users SET active=false, email=concat('anon-', id, '@removido.invalid'), name='Anonimizado' WHERE employee_id=$1", [e.id]);
  await audit(req, { action: 'lgpd_anonymize', entity: 'employee', entityId: e.id, before: { confirm } });
  res.json({ ok: true });
});

r.get('/system/info', (_req, res) => res.json({ consent_term_version: config.consentTermVersion, session_idle_min: config.sessionIdleMin }));

export default r;
