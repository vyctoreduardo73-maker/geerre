import { Router } from 'express';
import QRCode from 'qrcode';
import crypto from 'node:crypto';
import { z } from 'zod';
import { one, many, tx } from '../db.js';
import { requireRole, requireCompany, employeeScope } from '../middleware/auth.js';
import { parse, notFound } from '../lib/http.js';
import { audit } from '../lib/audit.js';

const r = Router();
const admin = [requireRole('superadmin', 'company_admin'), requireCompany];

export async function allowedLocations(companyId, employee) {
  return many(
    `SELECT l.* FROM locations l
      WHERE l.company_id=$1 AND l.active AND (
        l.applies_to_all
        OR EXISTS (SELECT 1 FROM location_employees le WHERE le.location_id=l.id AND le.employee_id=$2)
        OR EXISTS (SELECT 1 FROM location_departments ld WHERE ld.location_id=l.id AND ld.department_id=$3))`,
    [companyId, employee.id, employee.department_id || '00000000-0000-0000-0000-000000000000']);
}

const schema = z.object({
  name: z.string().min(2).max(120),
  address: z.string().max(300).nullable().optional(),
  branch_id: z.string().uuid().nullable().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radius_m: z.number().int().min(10, 'Raio mínimo de 10 m').max(5000, 'Raio máximo de 5000 m'),
  applies_to_all: z.boolean().optional(),
  require_qr: z.boolean().optional(),
  active: z.boolean().optional(),
  employee_ids: z.array(z.string().uuid()).optional(),
  department_ids: z.array(z.string().uuid()).optional(),
});

const LIST = `SELECT l.id, l.name, l.address, l.branch_id, l.lat, l.lng, l.radius_m, l.applies_to_all, l.require_qr, l.active, l.created_at,
    b.name AS branch,
    (SELECT coalesce(json_agg(employee_id), '[]') FROM location_employees WHERE location_id=l.id) AS employee_ids,
    (SELECT coalesce(json_agg(department_id), '[]') FROM location_departments WHERE location_id=l.id) AS department_ids
  FROM locations l LEFT JOIN branches b ON b.id=l.branch_id`;

r.get('/', requireCompany, async (req, res) => {
  res.json(await many(`${LIST} WHERE l.company_id=$1 ORDER BY l.name`, [req.companyId]));
});

async function setLinks(c, companyId, id, body) {
  if (body.employee_ids) {
    await c.query('DELETE FROM location_employees WHERE location_id=$1', [id]);
    for (const e of body.employee_ids) {
      await c.query('INSERT INTO location_employees(location_id, employee_id) SELECT $1, id FROM employees WHERE id=$2 AND company_id=$3 ON CONFLICT DO NOTHING', [id, e, companyId]);
    }
  }
  if (body.department_ids) {
    await c.query('DELETE FROM location_departments WHERE location_id=$1', [id]);
    for (const d of body.department_ids) {
      await c.query('INSERT INTO location_departments(location_id, department_id) SELECT $1, id FROM departments WHERE id=$2 AND company_id=$3 ON CONFLICT DO NOTHING', [id, d, companyId]);
    }
  }
}

r.post('/', ...admin, async (req, res) => {
  const b = parse(schema, req.body);
  if (b.branch_id && !(await one('SELECT 1 FROM branches WHERE id=$1 AND company_id=$2', [b.branch_id, req.companyId]))) throw notFound('Filial inválida.');
  const row = await tx(async (c) => {
    const l = (await c.query(
      `INSERT INTO locations(company_id,name,address,branch_id,lat,lng,radius_m,applies_to_all,require_qr,active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [req.companyId, b.name, b.address || null, b.branch_id || null, b.lat, b.lng, b.radius_m, !!b.applies_to_all, !!b.require_qr, b.active ?? true])).rows[0];
    await setLinks(c, req.companyId, l.id, b);
    const full = (await c.query(`${LIST} WHERE l.id=$1`, [l.id])).rows[0];
    await audit(req, { action: 'create', entity: 'location', entityId: l.id, after: full }, c);
    return full;
  });
  res.status(201).json(row);
});

r.put('/:id', ...admin, async (req, res) => {
  const b = parse(schema.partial(), req.body);
  const before = await one(`${LIST} WHERE l.id=$1 AND l.company_id=$2`, [req.params.id, req.companyId]);
  if (!before) throw notFound();
  const after = await tx(async (c) => {
    const cols = ['name', 'address', 'branch_id', 'lat', 'lng', 'radius_m', 'applies_to_all', 'require_qr', 'active'].filter((k) => b[k] !== undefined);
    if (cols.length) {
      await c.query(`UPDATE locations SET ${cols.map((k, i) => `${k}=$${i + 3}`).join(',')}, updated_at=now() WHERE id=$1 AND company_id=$2`,
        [req.params.id, req.companyId, ...cols.map((k) => b[k])]);
    }
    await setLinks(c, req.companyId, req.params.id, b);
    const full = (await c.query(`${LIST} WHERE l.id=$1`, [req.params.id])).rows[0];
    await audit(req, { action: 'update', entity: 'location', entityId: req.params.id, before, after: full }, c);
    return full;
  });
  res.json(after);
});

/** QR Code impresso no local (identificação complementar opcional) */
r.get('/:id/qrcode', ...admin, async (req, res) => {
  const l = await one('SELECT id, name, qr_secret FROM locations WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!l) throw notFound();
  const payload = `PONTOQR:${l.id}:${l.qr_secret}`;
  res.json({ name: l.name, payload, qr: await QRCode.toDataURL(payload, { width: 480, margin: 2 }) });
});

r.post('/:id/qrcode/rotate', ...admin, async (req, res) => {
  const l = await one('UPDATE locations SET qr_secret=$3 WHERE id=$1 AND company_id=$2 RETURNING id', [req.params.id, req.companyId, crypto.randomBytes(24).toString('hex')]);
  if (!l) throw notFound();
  await audit(req, { action: 'rotate_qr', entity: 'location', entityId: l.id });
  res.json({ ok: true });
});

/** Dados para o mapa: locais + registros e tentativas recentes com coordenadas */
r.get('/map/data', requireRole('superadmin', 'company_admin', 'manager'), requireCompany, async (req, res) => {
  const days = Math.min(Number(req.query.days) || 7, 90);
  const scope = employeeScope(req, 'e', 3);
  const [locations, punches, attempts] = await Promise.all([
    many('SELECT id, name, lat, lng, radius_m, active, address FROM locations WHERE company_id=$1', [req.companyId]),
    many(`SELECT p.id, p.lat, p.lng, p.type, p.punched_at, p.location_name, p.distance_m, p.suspicious, e.full_name
            FROM punches p JOIN employees e ON e.id=p.employee_id
           WHERE p.company_id=$1 AND p.punched_at > now() - ($2 || ' days')::interval AND p.lat IS NOT NULL AND ${scope.sql}
           ORDER BY p.punched_at DESC LIMIT 1000`, [req.companyId, days, ...scope.params]),
    many(`SELECT a.id, a.lat, a.lng, a.reason_code, a.message, a.created_at, a.distance_m, e.full_name
            FROM punch_attempts a LEFT JOIN employees e ON e.id=a.employee_id
           WHERE a.company_id=$1 AND a.created_at > now() - ($2 || ' days')::interval AND a.lat IS NOT NULL AND (e.id IS NULL OR ${scope.sql})
           ORDER BY a.created_at DESC LIMIT 1000`, [req.companyId, days, ...scope.params]),
  ]);
  res.json({ locations, punches, attempts });
});

export default r;
