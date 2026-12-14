import { Router } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { requireRole, requireCompany, employeeScope, assertEmployeeAccess, isAdmin } from '../middleware/auth.js';
import { parse, bad, notFound, HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { hashPassword } from '../lib/crypto.js';
import { tempPassword } from './admin.js';
import { readFile, deleteFile } from '../lib/storage.js';
import { computeTimesheets, loadCompany, hourBank } from '../lib/timesheet.js';
import { zoned, addDays } from '../lib/time.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5_000_000 } });
const admin = [requireRole('superadmin', 'company_admin'), requireCompany];

export function cpfOk(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  for (const len of [9, 10]) {
    let s = 0;
    for (let i = 0; i < len; i++) s += Number(d[i]) * (len + 1 - i);
    const dv = ((s * 10) % 11) % 10;
    if (dv !== Number(d[len])) return false;
  }
  return true;
}

const empSchema = z.object({
  full_name: z.string().min(3).max(160),
  cpf: z.string().refine(cpfOk, 'CPF inválido'),
  registration: z.string().min(1).max(40),
  email: z.string().email().nullable().optional().or(z.literal('')),
  phone: z.string().max(30).nullable().optional(),
  position: z.string().max(100).nullable().optional(),
  department_id: z.string().uuid().nullable().optional(),
  branch_id: z.string().uuid().nullable().optional(),
  admission_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  schedule_id: z.string().uuid().nullable().optional(),
  manager_id: z.string().uuid().nullable().optional(),
  active: z.boolean().optional(),
  hour_bank_initial_min: z.number().int().min(-100000).max(100000).optional(),
  location_ids: z.array(z.string().uuid()).optional(),
  create_user: z.boolean().optional(),
  user_role: z.enum(['employee', 'manager', 'company_admin']).optional(),
});

async function validateRefs(companyId, b) {
  const checks = [['department_id', 'departments'], ['branch_id', 'branches'], ['schedule_id', 'schedules'], ['manager_id', 'employees']];
  for (const [k, t] of checks) {
    if (b[k] && !(await one(`SELECT 1 FROM ${t} WHERE id=$1 AND company_id=$2`, [b[k], companyId]))) throw bad(`Referência inválida: ${k}`);
  }
  for (const lid of b.location_ids || []) {
    if (!(await one('SELECT 1 FROM locations WHERE id=$1 AND company_id=$2', [lid, companyId]))) throw bad('Local inválido.');
  }
}

const SELECT = `SELECT e.*, d.name AS department, b.name AS branch, s.name AS schedule, m.full_name AS manager,
       u.id AS user_id, u.email AS user_email, u.role AS user_role,
       (SELECT coalesce(json_agg(le.location_id), '[]') FROM location_employees le WHERE le.employee_id=e.id) AS location_ids
  FROM employees e
  LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN branches b ON b.id=e.branch_id
  LEFT JOIN schedules s ON s.id=e.schedule_id LEFT JOIN employees m ON m.id=e.manager_id
  LEFT JOIN users u ON u.employee_id=e.id`;

r.get('/', requireCompany, async (req, res) => {
  const scope = employeeScope(req, 'e', 2);
  const params = [req.companyId, ...scope.params];
  let where = `e.company_id=$1 AND ${scope.sql}`;
  const add = (sql, v) => { params.push(v); where += ` AND ${sql.replace('?', `$${params.length}`)}`; };
  if (req.query.department_id) add('e.department_id=?', req.query.department_id);
  if (req.query.branch_id) add('e.branch_id=?', req.query.branch_id);
  if (req.query.active === 'true') where += ' AND e.active';
  if (req.query.active === 'false') where += ' AND NOT e.active';
  if (req.query.search) {
    params.push(`%${String(req.query.search).slice(0, 80)}%`);
    const i = params.length;
    where += ` AND (e.full_name ILIKE $${i} OR e.registration ILIKE $${i} OR e.cpf LIKE $${i})`;
  }
  const rows = await many(`${SELECT} WHERE ${where} ORDER BY e.full_name`, params);
  res.json(rows.map(mask(req)));
});

/** Mascara CPF para quem não é administrador (minimização — LGPD) */
const mask = (req) => (e) => (isAdmin(req) ? e : { ...e, cpf: e.cpf ? `***.${e.cpf.slice(3, 6)}.***-**` : null });

r.get('/:id', requireCompany, async (req, res) => {
  await assertEmployeeAccess(req, req.params.id);
  const e = await one(`${SELECT} WHERE e.id=$1 AND e.company_id=$2`, [req.params.id, req.companyId]);
  if (!e) throw notFound();
  res.json(mask(req)(e));
});

/** Histórico completo do funcionário */
r.get('/:id/history', requireCompany, async (req, res) => {
  const emp = await assertEmployeeAccess(req, req.params.id);
  const company = await loadCompany(req.companyId);
  const today = zoned(Date.now(), company.timezone).date;
  const [punches, attempts, requests, docs, auditRows, consents, bank] = await Promise.all([
    many(`SELECT p.id, p.type, p.punched_at, p.work_date, p.location_name, p.distance_m, p.protocol, p.source, p.suspicious,
                 EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id) AS annulled
            FROM punches p WHERE p.employee_id=$1 ORDER BY p.punched_at DESC LIMIT 60`, [emp.id]),
    many('SELECT id, reason_code, message, created_at, distance_m, suspicious FROM punch_attempts WHERE employee_id=$1 ORDER BY created_at DESC LIMIT 30', [emp.id]),
    many('SELECT id, work_date, category, status, created_at FROM adjustment_requests WHERE employee_id=$1 ORDER BY created_at DESC LIMIT 30', [emp.id]),
    many('SELECT id, kind, title, status, date_from, date_to, created_at FROM documents WHERE employee_id=$1 ORDER BY created_at DESC LIMIT 30', [emp.id]),
    isAdmin(req) ? many(`SELECT id, action, entity, user_name, created_at FROM audit_logs WHERE company_id=$1 AND entity_id=$2 ORDER BY id DESC LIMIT 50`, [req.companyId, emp.id]) : [],
    many('SELECT term_version, accepted_at, revoked_at FROM biometric_consents WHERE employee_id=$1 ORDER BY accepted_at DESC', [emp.id]),
    hourBank(company, emp, today),
  ]);
  const last30 = await computeTimesheets(company, [emp], addDays(today, -29), today);
  res.json({ punches, attempts, requests, documents: docs, audit: auditRows, consents, hour_bank: bank, totals_30d: last30.get(emp.id).totals });
});

r.get('/:id/photo', requireCompany, async (req, res) => {
  const e = await assertEmployeeAccess(req, req.params.id);
  if (!e.photo_path) throw notFound();
  const buf = await readFile(e.photo_path);
  if (!buf) throw notFound();
  res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'private, no-store').send(buf);
});

async function setLocations(c, employeeId, ids) {
  if (!ids) return;
  await c.query('DELETE FROM location_employees WHERE employee_id=$1', [employeeId]);
  for (const id of ids) await c.query('INSERT INTO location_employees(location_id, employee_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, employeeId]);
}

const COLS = ['full_name', 'cpf', 'registration', 'email', 'phone', 'position', 'department_id', 'branch_id', 'admission_date', 'schedule_id', 'manager_id', 'hour_bank_initial_min'];

async function createEmployee(req, c, b) {
  const vals = COLS.map((k) => (k === 'cpf' ? b.cpf.replace(/\D/g, '') : (b[k] === '' ? null : b[k] ?? (k === 'hour_bank_initial_min' ? 0 : null))));
  const e = (await c.query(`INSERT INTO employees(company_id, ${COLS.join(',')}) VALUES ($1, ${COLS.map((_, i) => `$${i + 2}`).join(',')}) RETURNING *`,
    [req.companyId, ...vals])).rows[0];
  await setLocations(c, e.id, b.location_ids);
  let credentials = null;
  if (b.create_user && b.email) {
    const exists = (await c.query('SELECT 1 FROM users WHERE lower(email)=lower($1)', [b.email])).rows[0];
    if (exists) throw bad(`E-mail ${b.email} já possui usuário.`);
    const pw = tempPassword();
    await c.query(`INSERT INTO users(company_id, role, name, email, password_hash, employee_id, must_change_password) VALUES ($1,$2,$3,$4,$5,$6,true)`,
      [req.companyId, b.user_role || 'employee', b.full_name, b.email, await hashPassword(pw), e.id]);
    credentials = { email: b.email, temp_password: pw };
  }
  await audit(req, { action: 'create', entity: 'employee', entityId: e.id, after: e }, c);
  return { employee: e, credentials };
}

r.post('/', ...admin, async (req, res) => {
  const b = parse(empSchema, req.body);
  await validateRefs(req.companyId, b);
  try {
    const out = await tx((c) => createEmployee(req, c, b));
    res.status(201).json(out);
  } catch (e) {
    if (e.code === '23505') throw bad('CPF ou matrícula já cadastrados nesta empresa.', 'DUPLICATE');
    throw e;
  }
});

r.put('/:id', ...admin, async (req, res) => {
  const b = parse(empSchema.partial(), req.body);
  await validateRefs(req.companyId, b);
  if (b.manager_id && b.manager_id === req.params.id) throw bad('Funcionário não pode ser gestor de si mesmo.');
  const before = await one('SELECT * FROM employees WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!before) throw notFound();
  const keys = [...COLS, 'active'].filter((k) => b[k] !== undefined);
  try {
    const after = await tx(async (c) => {
      let row = before;
      if (keys.length) {
        const vals = keys.map((k) => (k === 'cpf' ? b.cpf.replace(/\D/g, '') : b[k] === '' ? null : b[k]));
        row = (await c.query(`UPDATE employees SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(',')}, updated_at=now() WHERE id=$1 AND company_id=$2 RETURNING *`,
          [req.params.id, req.companyId, ...vals])).rows[0];
      }
      await setLocations(c, req.params.id, b.location_ids);
      if (b.active === false) {
        await c.query('UPDATE users SET active=false WHERE employee_id=$1', [req.params.id]);
        await c.query('UPDATE sessions SET revoked_at=now() WHERE user_id IN (SELECT id FROM users WHERE employee_id=$1) AND revoked_at IS NULL', [req.params.id]);
      }
      if (b.active === true) await c.query('UPDATE users SET active=true WHERE employee_id=$1', [req.params.id]);
      await audit(req, { action: 'update', entity: 'employee', entityId: row.id, before, after: { ...row, location_ids: b.location_ids } }, c);
      return row;
    });
    res.json(after);
  } catch (e) {
    if (e.code === '23505') throw bad('CPF ou matrícula já cadastrados nesta empresa.', 'DUPLICATE');
    throw e;
  }
});

// ---------------------------------------------------------------- Exclusão
// Só exclui de vez quem não tem registros de ponto (que são imutáveis e devem ser guardados
// por 5 anos — Portaria MTP 671/2021). Quem já registrou ponto deve ser desligado (inativado).
r.delete('/:id', ...admin, async (req, res) => {
  const emp = await one('SELECT * FROM employees WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!emp) throw notFound();
  if (req.user.employee_id === emp.id) throw bad('Você não pode excluir o seu próprio cadastro.', 'SELF_DELETE');
  const { n } = await one('SELECT count(*)::int AS n FROM punches WHERE employee_id=$1', [emp.id]);
  if (n > 0) {
    throw new HttpError(409, `${emp.full_name} já tem ${n} registro(s) de ponto. Pela lei, esses registros precisam ser guardados por 5 anos, então o cadastro não pode ser apagado. Use "Desligar": o acesso é bloqueado na hora e a biometria é apagada automaticamente em 30 dias.`, 'HAS_PUNCHES', { punches: n });
  }
  const files = [emp.photo_path, ...(await many('SELECT file_path FROM documents WHERE employee_id=$1', [emp.id])).map((d) => d.file_path)].filter(Boolean);
  await tx(async (c) => {
    await c.query('DELETE FROM users WHERE employee_id=$1', [emp.id]);
    await c.query('DELETE FROM employees WHERE id=$1', [emp.id]);
    await audit(req, { action: 'delete', entity: 'employee', entityId: emp.id, before: emp }, c);
  });
  for (const f of files) await deleteFile(f).catch(() => {});
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Importação por planilha
const HEADERS = ['nome', 'cpf', 'matricula', 'email', 'telefone', 'cargo', 'departamento', 'filial', 'admissao', 'escala', 'criar_usuario'];

r.get('/import/template', ...admin, async (_req, res) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Funcionarios');
  ws.addRow(HEADERS);
  ws.addRow(['Maria da Silva', '529.982.247-25', '1001', 'maria@empresa.com', '(11) 99999-0000', 'Analista', 'Financeiro', 'Matriz', '2024-03-01', 'Comercial (seg-sex 08-17)', 'sim']);
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => { c.width = 22; });
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', 'attachment; filename="modelo-funcionarios.xlsx"');
  await wb.xlsx.write(res);
  res.end();
});

const cellText = (v) => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && 'text' in v) return String(v.text);
  if (typeof v === 'object' && 'result' in v) return String(v.result);
  return String(v).trim();
};

r.post('/import', ...admin, upload.single('file'), async (req, res) => {
  if (!req.file) throw bad('Envie a planilha .xlsx.');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(req.file.buffer); } catch { throw bad('Arquivo inválido. Use o modelo .xlsx.'); }
  const ws = wb.worksheets[0];
  const header = (ws.getRow(1).values || []).slice(1).map((h) => cellText(h).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
  const idx = Object.fromEntries(HEADERS.map((h) => [h, header.indexOf(h)]));
  if (idx.nome < 0 || idx.cpf < 0 || idx.matricula < 0) throw bad('Colunas obrigatórias: nome, cpf, matricula.');
  const lookup = async (table, name) => {
    if (!name) return null;
    const row = await one(`SELECT id FROM ${table} WHERE company_id=$1 AND lower(name)=lower($2)`, [req.companyId, name]);
    if (row) return row.id;
    if (table === 'schedules') throw new Error(`Escala "${name}" não encontrada`);
    return (await one(`INSERT INTO ${table}(company_id, name) VALUES ($1,$2) RETURNING id`, [req.companyId, name])).id;
  };
  const results = [];
  const rows = [];
  ws.eachRow((row, n) => { if (n > 1) rows.push({ n, vals: row.values.slice(1).map(cellText) }); });
  if (rows.length > 2000) throw bad('Máximo de 2000 linhas por importação.');
  for (const { n, vals } of rows) {
    const get = (h) => (idx[h] >= 0 ? vals[idx[h]] || '' : '');
    if (!get('nome') && !get('cpf')) continue;
    try {
      const b = parse(empSchema, {
        full_name: get('nome'), cpf: get('cpf'), registration: get('matricula'), email: get('email') || null, phone: get('telefone') || null,
        position: get('cargo') || null, admission_date: /^\d{4}-\d{2}-\d{2}$/.test(get('admissao')) ? get('admissao') : null,
        create_user: /^(sim|s|yes|1|true)$/i.test(get('criar_usuario')),
      });
      b.department_id = await lookup('departments', get('departamento'));
      b.branch_id = await lookup('branches', get('filial'));
      b.schedule_id = await lookup('schedules', get('escala'));
      const out = await tx((c) => createEmployee(req, c, b));
      results.push({ row: n, ok: true, name: b.full_name, credentials: out.credentials });
    } catch (e) {
      results.push({ row: n, ok: false, error: e.code === '23505' ? 'CPF ou matrícula duplicados' : e.message });
    }
  }
  await audit(req, { action: 'import', entity: 'employee', after: { total: results.length, ok: results.filter((x) => x.ok).length } });
  res.json({ imported: results.filter((x) => x.ok).length, failed: results.filter((x) => !x.ok).length, results });
});

export default r;
