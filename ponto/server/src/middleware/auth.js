import { one, q } from '../db.js';
import { config } from '../config.js';
import { sha256, randomToken } from '../lib/crypto.js';
import { HttpError, forbidden } from '../lib/http.js';

export const COOKIE = 'ponto_sid';

export async function createSession(res, req, user, stage = 'full') {
  const token = randomToken(32);
  const expires = new Date(Date.now() + config.sessionMaxHours * 3_600_000);
  await q('INSERT INTO sessions(user_id, token_hash, stage, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [user.id, sha256(token), stage, req.ip, (req.get('user-agent') || '').slice(0, 300), expires]);
  res.cookie(COOKIE, token, {
    httpOnly: true, secure: config.cookieSecure, sameSite: 'strict', path: '/', expires,
  });
  return token;
}

export async function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) await q('UPDATE sessions SET revoked_at=now() WHERE token_hash=$1', [sha256(token)]);
  res.clearCookie(COOKIE, { path: '/' });
}

/** Carrega sessão/usuário. Não exige autenticação (use requireAuth). */
export async function loadSession(req, _res, next) {
  try {
    const token = req.cookies?.[COOKIE];
    if (!token) return next();
    const row = await one(
      `SELECT s.id AS session_id, s.stage, s.last_seen_at, s.expires_at, extract(epoch FROM now() - s.last_seen_at) * 1000 AS idle_ms, u.*,
              c.name AS company_name, c.timezone AS company_tz, c.active AS company_active, c.require_admin_2fa
         FROM sessions s JOIN users u ON u.id=s.user_id
         LEFT JOIN companies c ON c.id=u.company_id
        WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
      [sha256(token)],
    );
    if (!row) return next();
    const idleMs = Number(row.idle_ms);
    if (idleMs > config.sessionIdleMin * 60_000 || !row.active || (row.company_id && !row.company_active)) {
      await q('UPDATE sessions SET revoked_at=now() WHERE id=$1', [row.session_id]);
      return next();
    }
    if (idleMs > 30_000) q('UPDATE sessions SET last_seen_at=now() WHERE id=$1', [row.session_id]).catch(() => {});
    req.session = { id: row.session_id, stage: row.stage };
    req.user = {
      id: row.id, role: row.role, name: row.name, email: row.email, company_id: row.company_id,
      employee_id: row.employee_id, totp_enabled: row.totp_enabled, kiosk_location_id: row.kiosk_location_id,
      company_name: row.company_name, company_tz: row.company_tz, must_change_password: row.must_change_password,
    };
    // contexto de empresa: superadmin pode atuar em qualquer empresa via cabeçalho
    req.companyId = row.company_id;
    if (row.role === 'superadmin') {
      const h = req.get('x-company-id');
      if (h && /^[0-9a-f-]{36}$/i.test(h)) req.companyId = h;
    }
    next();
  } catch (e) { next(e); }
}

/** Exige sessão completa (2FA concluído quando aplicável). */
export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Sessão expirada ou inválida. Faça login novamente.', 'UNAUTHENTICATED'));
  if (req.session.stage !== 'full') return next(new HttpError(401, 'Autenticação de dois fatores pendente.', 'MFA_REQUIRED'));
  next();
}

export const ROLE_RANK = { employee: 1, kiosk: 1, manager: 2, company_admin: 3, superadmin: 4 };

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Não autenticado.', 'UNAUTHENTICATED'));
    if (!roles.includes(req.user.role)) return next(forbidden('Seu perfil não tem permissão para esta ação.'));
    next();
  };
}

/** Exige contexto de empresa definido */
export function requireCompany(req, _res, next) {
  if (!req.companyId) return next(new HttpError(400, 'Selecione uma empresa para continuar.', 'COMPANY_REQUIRED'));
  next();
}

/** Proteção CSRF: requisições que alteram estado exigem cabeçalho customizado (além de SameSite=Strict). */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'ponto-web') return next(forbidden('Requisição bloqueada (CSRF).'));
  next();
}

/**
 * Filtro de escopo de funcionários conforme o perfil.
 * Retorna fragmento SQL + params adicionais para restringir `e` (alias employees).
 */
export function employeeScope(req, alias = 'e', paramIndex = 2) {
  const u = req.user;
  if (u.role === 'company_admin' || u.role === 'superadmin') return { sql: 'TRUE', params: [] };
  if (u.role === 'manager') {
    return { sql: `(${alias}.manager_id = $${paramIndex} OR ${alias}.id = $${paramIndex})`, params: [u.employee_id || '00000000-0000-0000-0000-000000000000'] };
  }
  return { sql: `${alias}.id = $${paramIndex}`, params: [u.employee_id || '00000000-0000-0000-0000-000000000000'] };
}

/** Garante que o usuário pode ver o funcionário informado */
export async function assertEmployeeAccess(req, employeeId) {
  const scope = employeeScope(req, 'e', 3);
  const row = await one(`SELECT e.* FROM employees e WHERE e.company_id=$1 AND e.id=$2 AND ${scope.sql}`, [req.companyId, employeeId, ...scope.params]);
  if (!row) throw forbidden('Funcionário fora do seu escopo de acesso.');
  return row;
}

export const isAdmin = (req) => ['company_admin', 'superadmin'].includes(req.user?.role);
export const isManagerOrAdmin = (req) => ['manager', 'company_admin', 'superadmin'].includes(req.user?.role);
