import { many, q } from '../db.js';

/**
 * Envia notificação para usuários. Usa dedupe_key para não repetir alertas.
 * @param {object} n {companyId, userIds, type, severity, title, message, link, dedupeKey}
 */
export async function notify({ companyId, userIds, type, severity = 'info', title, message, link = null, dedupeKey = null }) {
  for (const uid of new Set(userIds.filter(Boolean))) {
    await q(
      `INSERT INTO notifications(company_id,user_id,type,severity,title,message,link,dedupe_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [companyId, uid, type, severity, title, message, link, dedupeKey ? `${dedupeKey}` : null],
    );
  }
}

/** Usuários que devem receber alertas sobre um funcionário: admins da empresa + gestor direto */
export async function supervisorsOf(companyId, employeeId) {
  const rows = await many(
    `SELECT u.id FROM users u WHERE u.company_id=$1 AND u.active AND u.role='company_admin'
     UNION
     SELECT u.id FROM employees e JOIN users u ON u.employee_id = e.manager_id
      WHERE e.id=$2 AND u.active AND u.role IN ('manager','company_admin')`,
    [companyId, employeeId],
  );
  return rows.map((r) => r.id);
}

export async function companyEnabled(company, key) {
  return (company.notification_settings || {})[key] !== false;
}
