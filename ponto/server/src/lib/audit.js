import { q } from '../db.js';

/** Registra uma ação na trilha de auditoria (somente-inclusão). */
export async function audit(req, { action, entity, entityId = null, before = null, after = null, companyId }, client = null) {
  const u = req?.user;
  const strip = (o) => {
    if (!o || typeof o !== 'object') return o;
    const c = { ...o };
    for (const k of ['password_hash', 'totp_secret_enc', 'descriptor_enc', 'qr_secret', 'token_hash']) if (k in c) c[k] = '[protegido]';
    return c;
  };
  const params = [companyId ?? req?.companyId ?? null, u?.id ?? null, u?.name ?? null, action, entity, entityId ? String(entityId) : null,
    before ? JSON.stringify(strip(before)) : null, after ? JSON.stringify(strip(after)) : null, req?.ip ?? null];
  const sql = 'INSERT INTO audit_logs(company_id,user_id,user_name,action,entity,entity_id,before,after,ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)';
  return client ? client.query(sql, params) : q(sql, params);
}

export async function accessLog(req, { userId = null, companyId = null, email = null, event, success }) {
  await q('INSERT INTO access_logs(company_id,user_id,email,event,success,ip,user_agent) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [companyId, userId, email, event, success, req.ip, (req.get('user-agent') || '').slice(0, 300)]);
}
