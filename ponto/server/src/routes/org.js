// Departamentos, filiais, feriados e escalas.
import { Router } from 'express';
import { z } from 'zod';
import { one, many } from '../db.js';
import { requireRole, requireCompany } from '../middleware/auth.js';
import { parse, notFound, bad } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { expectedFor } from '../lib/journey.js';
import { addDays } from '../lib/time.js';

const r = Router();
const admin = [requireRole('superadmin', 'company_admin'), requireCompany];
const anyStaff = [requireCompany];

/** CRUD simples com auditoria para tabelas da empresa */
function crud(path, table, schema, { orderBy = 'name', listSql = null, check = null } = {}) {
  r.get(`/${path}`, ...anyStaff, async (req, res) => {
    res.json(await many(listSql || `SELECT * FROM ${table} WHERE company_id=$1 ORDER BY ${orderBy}`, [req.companyId]));
  });
  r.post(`/${path}`, ...admin, async (req, res) => {
    const body = parse(schema, req.body);
    if (check) check(body);
    const keys = Object.keys(body);
    const vals = keys.map((k) => (body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]));
    try {
      const row = await one(
        `INSERT INTO ${table}(company_id, ${keys.join(',')}) VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(',')}) RETURNING *`,
        [req.companyId, ...vals]);
      await audit(req, { action: 'create', entity: table, entityId: row.id, after: row });
      res.status(201).json(row);
    } catch (e) {
      if (e.code === '23505') throw bad('Já existe um registro com esses dados.', 'DUPLICATE');
      throw e;
    }
  });
  r.put(`/${path}/:id`, ...admin, async (req, res) => {
    const body = parse(schema.partial().extend({ active: z.boolean().optional() }), req.body);
    const before = await one(`SELECT * FROM ${table} WHERE id=$1 AND company_id=$2`, [req.params.id, req.companyId]);
    if (!before) throw notFound();
    if (check) check({ ...before, ...body });
    const keys = Object.keys(body).filter((k) => k in before);
    if (!keys.length) return res.json(before);
    const vals = keys.map((k) => (body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]));
    try {
      const after = await one(`UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(',')} WHERE id=$1 AND company_id=$2 RETURNING *`,
        [req.params.id, req.companyId, ...vals]);
      await audit(req, { action: 'update', entity: table, entityId: after.id, before, after });
      res.json(after);
    } catch (e) {
      if (e.code === '23505') throw bad('Já existe um registro com esses dados.', 'DUPLICATE');
      throw e;
    }
  });
  r.delete(`/${path}/:id`, ...admin, async (req, res) => {
    const before = await one(`SELECT * FROM ${table} WHERE id=$1 AND company_id=$2`, [req.params.id, req.companyId]);
    if (!before) throw notFound();
    try {
      await one(`DELETE FROM ${table} WHERE id=$1 AND company_id=$2`, [req.params.id, req.companyId]);
    } catch (e) {
      if (e.code === '23503') throw bad('Registro em uso. Desative-o em vez de excluir.', 'IN_USE');
      throw e;
    }
    await audit(req, { action: 'delete', entity: table, entityId: before.id, before });
    res.json({ ok: true });
  });
}

crud('departments', 'departments', z.object({ name: z.string().min(2).max(100) }), {
  listSql: `SELECT d.*, (SELECT count(*)::int FROM employees e WHERE e.department_id=d.id AND e.active) AS employees
              FROM departments d WHERE d.company_id=$1 ORDER BY d.name`,
});
crud('branches', 'branches', z.object({ name: z.string().min(2).max(100), address: z.string().max(300).nullable().optional() }), {
  listSql: `SELECT b.*, (SELECT count(*)::int FROM employees e WHERE e.branch_id=b.id AND e.active) AS employees,
                   (SELECT count(*)::int FROM locations l WHERE l.branch_id=b.id AND l.active) AS locations
              FROM branches b WHERE b.company_id=$1 ORDER BY b.name`,
});
crud('holidays', 'holidays', z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().min(2).max(100), branch_id: z.string().uuid().nullable().optional(),
}), { listSql: `SELECT h.*, b.name AS branch FROM holidays h LEFT JOIN branches b ON b.id=h.branch_id WHERE h.company_id=$1 ORDER BY h.date` });

// ---------------------------------------------------------------- Escalas
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const shift = z.object({ start: hhmm, end: hhmm, break_start: hhmm.optional().nullable(), break_end: hhmm.optional().nullable(), break_min: z.number().int().min(0).max(240).optional() });
const scheduleSchema = z.object({
  name: z.string().min(2).max(100),
  type: z.enum(['weekly', '12x36', 'flexible', 'custom']),
  config: z.any(),
  tolerance_min: z.number().int().min(0).max(60).nullable().optional(),
});
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const configSchemas = {
  weekly: z.object({ days: z.record(z.string().regex(/^[0-6]$/), shift.nullable()) }),
  '12x36': z.object({ start: hhmm, end: hhmm, break_min: z.number().int().min(0).max(240), anchor_date: date }),
  flexible: z.object({ daily_minutes: z.number().int().min(60).max(720), break_min: z.number().int().min(0).max(240), days: z.array(z.number().int().min(0).max(6)).min(1), window_start: hhmm.optional(), window_end: hhmm.optional() }),
  custom: z.object({ cycle_start: date, cycle: z.array(shift.nullable()).min(1).max(60) }),
};
/** Valida a configuração conforme o tipo (também no PUT, sobre o registro resultante) */
function checkSchedule(s) {
  const ok = configSchemas[s.type]?.safeParse(s.config || {});
  if (ok && !ok.success) {
    const i = ok.error.issues[0];
    throw bad(`Configuração inválida para escala ${s.type}: ${i.path.join('.')} ${i.message}`.trim(), 'VALIDATION');
  }
}

crud('schedules', 'schedules', scheduleSchema, {
  check: checkSchedule,
  listSql: `SELECT s.*, (SELECT count(*)::int FROM employees e WHERE e.schedule_id=s.id AND e.active) AS employees
              FROM schedules s WHERE s.company_id=$1 ORDER BY s.name`,
});

/** Pré-visualização dos próximos dias de uma escala */
r.get('/schedules/:id/preview', requireCompany, async (req, res) => {
  const s = await one('SELECT * FROM schedules WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!s) throw notFound();
  const from = String(req.query.from || new Date().toISOString().slice(0, 10));
  const days = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(from, i);
    days.push({ date: d, ...expectedFor(s, d) });
  }
  res.json(days);
});

export default r;
