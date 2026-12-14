// Autocadastro de funcionários por QR Code da empresa.
//  - Administração (ADM da empresa): ver/configurar o QR, ativar/desativar e gerar novo.
//  - Público: abrir o convite (nome da empresa) e criar a própria conta.
import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import QRCode from 'qrcode';
import { z } from 'zod';
import { one, q, many, tx } from '../db.js';
import { hashPassword, passwordPolicyError, randomToken } from '../lib/crypto.js';
import { createSession, requireRole, requireCompany } from '../middleware/auth.js';
import { parse, bad, notFound, HttpError } from '../lib/http.js';
import { audit, accessLog } from '../lib/audit.js';
import { notify } from '../lib/notify.js';
import { cpfOk } from './employees.js';

const newToken = () => randomToken(18);

async function getOrCreate(companyId) {
  return (await one('SELECT * FROM company_invites WHERE company_id=$1', [companyId]))
    || one('INSERT INTO company_invites(company_id, token) VALUES ($1,$2) ON CONFLICT (company_id) DO UPDATE SET company_id=EXCLUDED.company_id RETURNING *', [companyId, newToken()]);
}

function originOf(req) {
  const o = String(req.query.origin || '');
  if (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)) return o;
  return `${req.protocol}://${req.get('x-forwarded-host') || req.get('host')}`;
}

async function view(req, inv) {
  const url = `${originOf(req)}/cadastro/${inv.token}`;
  return {
    active: inv.active, schedule_id: inv.schedule_id, location_ids: inv.location_ids, signups: inv.signups, url,
    qr: await QRCode.toDataURL(url, { width: 520, margin: 2 }),
  };
}

// ---------------------------------------------------------------- administração (montado em /api/admin/invite)
export const adminInvite = Router();
const admin = [requireRole('superadmin', 'company_admin'), requireCompany];

adminInvite.get('/', ...admin, async (req, res) => res.json(await view(req, await getOrCreate(req.companyId))));

adminInvite.put('/', ...admin, async (req, res) => {
  const b = parse(z.object({
    active: z.boolean().optional(),
    schedule_id: z.string().uuid().nullable().optional(),
    location_ids: z.array(z.string().uuid()).max(200).optional(),
  }), req.body);
  if (b.schedule_id && !(await one('SELECT 1 FROM schedules WHERE id=$1 AND company_id=$2', [b.schedule_id, req.companyId]))) throw bad('Escala inválida.');
  if (b.location_ids?.length) {
    const n = await one('SELECT count(*)::int AS n FROM locations WHERE company_id=$1 AND id = ANY($2::uuid[])', [req.companyId, b.location_ids]);
    if (n.n !== new Set(b.location_ids).size) throw bad('Local inválido.');
  }
  const before = await getOrCreate(req.companyId);
  const inv = await one(`UPDATE company_invites SET active=COALESCE($2, active), schedule_id=CASE WHEN $3 THEN $4::uuid ELSE schedule_id END,
      location_ids=COALESCE($5::uuid[], location_ids), updated_at=now() WHERE company_id=$1 RETURNING *`,
    [req.companyId, b.active ?? null, b.schedule_id !== undefined, b.schedule_id ?? null, b.location_ids ?? null]);
  await audit(req, { action: 'update', entity: 'company_invite', entityId: req.companyId, before: { ...before, token: '[protegido]' }, after: { ...inv, token: '[protegido]' } });
  res.json(await view(req, inv));
});

adminInvite.post('/rotate', ...admin, async (req, res) => {
  await getOrCreate(req.companyId);
  const inv = await one('UPDATE company_invites SET token=$2, updated_at=now() WHERE company_id=$1 RETURNING *', [req.companyId, newToken()]);
  await audit(req, { action: 'rotate', entity: 'company_invite', entityId: req.companyId });
  res.json(await view(req, inv));
});

// ---------------------------------------------------------------- público (montado em /api/public/invite)
export const publicInvite = Router();

let _limiter;
const signupLimiter = (req, res, next) => (_limiter ||= rateLimit({
  windowMs: 60 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (r) => ipKeyGenerator(r.ip || ''),
  message: { error: 'Muitos cadastros a partir desta conexão. Tente mais tarde.', code: 'RATE_LIMIT' },
  skip: () => process.env.NODE_ENV === 'test',
  validate: { creationStack: false },
}))(req, res, next);

async function openInvite(token) {
  const inv = await one(`SELECT i.*, c.name AS company_name, c.active AS company_active FROM company_invites i
    JOIN companies c ON c.id=i.company_id WHERE i.token=$1`, [String(token).slice(0, 100)]);
  if (!inv || !inv.active || !inv.company_active) throw new HttpError(404, 'Este QR Code de cadastro não é mais válido. Peça um novo ao RH.', 'INVITE_INVALID');
  return inv;
}

publicInvite.get('/:token', async (req, res) => {
  const inv = await openInvite(req.params.token);
  res.json({ company: inv.company_name });
});

publicInvite.post('/:token/signup', signupLimiter, async (req, res) => {
  const inv = await openInvite(req.params.token);
  const b = parse(z.object({
    full_name: z.string().trim().min(3, 'Informe seu nome completo').max(150),
    cpf: z.string().refine(cpfOk, 'CPF inválido'),
    email: z.string().trim().email('E-mail inválido').max(200),
    password: z.string().max(200),
  }), req.body);
  const err = passwordPolicyError(b.password);
  if (err) throw bad(err, 'WEAK_PASSWORD');
  const cpf = b.cpf.replace(/\D/g, '');
  const email = b.email.toLowerCase();
  const hash = await hashPassword(b.password);

  const user = await tx(async (c) => {
    if ((await c.query('SELECT 1 FROM users WHERE lower(email)=$1', [email])).rows[0]) {
      throw bad('Este e-mail já tem cadastro. Entre pela tela de login.', 'EMAIL_TAKEN');
    }
    let emp = (await c.query('SELECT * FROM employees WHERE company_id=$1 AND cpf=$2 FOR UPDATE', [inv.company_id, cpf])).rows[0];
    if (emp) {
      // funcionário já cadastrado pelo RH: só cria o acesso se ainda não tiver um
      if ((await c.query('SELECT 1 FROM users WHERE employee_id=$1', [emp.id])).rows[0]) throw bad('Este CPF já tem acesso. Entre pela tela de login ou peça ao RH para redefinir a senha.', 'CPF_TAKEN');
      if (!emp.active) throw bad('Cadastro inativo. Procure o RH.', 'EMPLOYEE_INACTIVE');
      if (!emp.email) emp = (await c.query('UPDATE employees SET email=$2, updated_at=now() WHERE id=$1 RETURNING *', [emp.id, email])).rows[0];
    } else {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`reg:${inv.company_id}`]);
      const next = (await c.query(`SELECT COALESCE(max(registration::bigint), 0) + 1 AS n FROM employees WHERE company_id=$1 AND registration ~ '^[0-9]{1,15}$'`, [inv.company_id])).rows[0].n;
      emp = (await c.query(`INSERT INTO employees(company_id, full_name, cpf, registration, email, schedule_id, admission_date)
        VALUES ($1,$2,$3,$4,$5,$6, CURRENT_DATE) RETURNING *`, [inv.company_id, b.full_name, cpf, String(next), email, inv.schedule_id])).rows[0];
      for (const lid of inv.location_ids || []) {
        await c.query('INSERT INTO location_employees(location_id, employee_id) SELECT $1,$2 WHERE EXISTS (SELECT 1 FROM locations WHERE id=$1 AND company_id=$3) ON CONFLICT DO NOTHING', [lid, emp.id, inv.company_id]);
      }
    }
    const u = (await c.query(`INSERT INTO users(company_id, role, name, email, password_hash, employee_id) VALUES ($1,'employee',$2,$3,$4,$5) RETURNING *`,
      [inv.company_id, emp.full_name, email, hash, emp.id])).rows[0];
    await c.query('UPDATE company_invites SET signups=signups+1 WHERE company_id=$1', [inv.company_id]);
    await audit({ ip: req.ip, user: { id: u.id, name: u.name } }, { action: 'self_signup', entity: 'employee', entityId: emp.id, companyId: inv.company_id, after: emp }, c);
    return { ...u, _emp: emp };
  });

  const admins = await many("SELECT id FROM users WHERE company_id=$1 AND active AND role='company_admin'", [inv.company_id]);
  const pending = [!user._emp.schedule_id && 'escala', !(await one('SELECT 1 FROM location_employees WHERE employee_id=$1', [user._emp.id])) && 'local autorizado'].filter(Boolean);
  await notify({
    companyId: inv.company_id, userIds: admins.map((a) => a.id), type: 'self_signup', severity: pending.length ? 'warning' : 'info',
    title: 'Novo funcionário cadastrado pelo QR Code',
    message: `${user._emp.full_name} (matrícula ${user._emp.registration}) criou o próprio acesso.${pending.length ? ` Falta definir: ${pending.join(' e ')}.` : ''}`,
    link: '/funcionarios',
  });
  await accessLog(req, { userId: user.id, companyId: inv.company_id, email, event: 'self_signup', success: true });
  await createSession(res, req, user, 'full');
  await q('UPDATE users SET last_login_at=now() WHERE id=$1', [user.id]);
  res.status(201).json({ ok: true, pending });
});
