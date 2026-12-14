// Rotinas automáticas: alertas de jornada, retenção de dados (LGPD) e backup.
import { many, q, pool } from '../db.js';
import { config } from '../config.js';
import { zoned, localToUtc, minToHhmm, addDays } from '../lib/time.js';
import { expectedFor } from '../lib/journey.js';
import { notify, supervisorsOf } from '../lib/notify.js';
import { deleteFile } from '../lib/storage.js';
import { hourBank } from '../lib/timesheet.js';
import { runBackup } from './backup.js';

/** Alertas: sem entrada, sem saída, jornada excedida. Executado a cada 5 min. */
export async function journeyAlerts(nowMs = Date.now()) {
  const companies = await many('SELECT * FROM companies WHERE active');
  for (const c of companies) {
    const ns = c.notification_settings || {};
    const today = zoned(nowMs, c.timezone).date;
    const nowMin = Math.round((nowMs - localToUtc(today, 0, c.timezone).getTime()) / 60_000);
    const holidays = new Map((await many('SELECT date, name FROM holidays WHERE company_id=$1 AND date=$2 AND branch_id IS NULL', [c.id, today])).map((h) => [h.date, h.name]));
    const emps = await many(`SELECT e.*, row_to_json(s) AS sched FROM employees e JOIN schedules s ON s.id=e.schedule_id WHERE e.company_id=$1 AND e.active`, [c.id]);
    for (const e of emps) {
      const exp = expectedFor(e.sched, today, holidays);
      const punches = await many(`SELECT type, punched_at FROM punches p WHERE employee_id=$1 AND work_date=$2
        AND NOT EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id) ORDER BY punched_at`, [e.id, today]);
      const tol = e.sched.tolerance_min ?? c.late_tolerance_min;
      const sup = () => supervisorsOf(c.id, e.id);
      const userRow = (await many('SELECT id FROM users WHERE employee_id=$1 AND active', [e.id]))[0];
      if (exp.workday && !exp.flexible && exp.start !== undefined) {
        if (!punches.length && ns.missing_entry !== false && nowMin > exp.start + Math.max(tol, 15) && nowMin < exp.end) {
          await notify({ companyId: c.id, userIds: [...(await sup()), userRow?.id], type: 'missing_entry', severity: 'warning', title: 'Entrada não registrada',
            message: `${e.full_name} ainda não registrou entrada (previsto ${minToHhmm(exp.start)}).`, link: '/presenca', dedupeKey: `noentry:${e.id}:${today}` });
        }
        const last = punches[punches.length - 1];
        if (last && last.type !== 'exit' && ns.missing_exit !== false && nowMin > exp.end + 60) {
          await notify({ companyId: c.id, userIds: [...(await sup()), userRow?.id], type: 'missing_exit', severity: 'warning', title: 'Saída não registrada',
            message: `${e.full_name} não registrou a saída (previsto ${minToHhmm(exp.end % 1440)}).`, link: '/presenca', dedupeKey: `noexit:${e.id}:${today}` });
        }
      }
      // jornada excedida: trabalhado hoje > previsto + limite de horas extras
      if (punches.length && ns.journey_exceeded !== false) {
        let worked = 0; let open = null;
        for (const p of punches) {
          const t = new Date(p.punched_at).getTime();
          if (['entry', 'break_in'].includes(p.type)) open = t; else if (open) { worked += (t - open) / 60_000; open = null; }
        }
        if (open) worked += (nowMs - open) / 60_000;
        const limit = (exp.expectedMin || 0) + (c.overtime_rules?.max_daily_overtime_min ?? 120);
        if (worked > limit && limit > 0) {
          await notify({ companyId: c.id, userIds: [...(await sup()), userRow?.id], type: 'journey_exceeded', severity: 'danger', title: 'Jornada excedida',
            message: `${e.full_name} ultrapassou o limite diário (${minToHhmm(worked)} trabalhadas).`, link: '/presenca', dedupeKey: `exceeded:${e.id}:${today}` });
        }
      }
    }
  }
}

/** Alerta semanal de banco de horas (segunda-feira) */
export async function hourBankAlerts(nowMs = Date.now()) {
  const companies = await many('SELECT * FROM companies WHERE active');
  for (const c of companies) {
    if ((c.notification_settings || {}).hour_bank === false || c.hour_bank_rules?.enabled === false) continue;
    const today = zoned(nowMs, c.timezone).date;
    const emps = await many('SELECT * FROM employees WHERE company_id=$1 AND active', [c.id]);
    for (const e of emps) {
      const bank = await hourBank(c, e, addDays(today, -1));
      if (Math.abs(bank.balance_min) < 8 * 60) continue;
      const u = (await many('SELECT id FROM users WHERE employee_id=$1 AND active', [e.id]))[0];
      await notify({ companyId: c.id, userIds: [...(await supervisorsOf(c.id, e.id)), u?.id], type: 'hour_bank', severity: bank.balance_min < 0 ? 'warning' : 'info',
        title: `Banco de horas ${bank.balance_min < 0 ? 'negativo' : 'positivo'}`, message: `${e.full_name}: saldo de ${minToHhmm(bank.balance_min)}.`, link: '/banco-horas', dedupeKey: `bank:${e.id}:${today}` });
    }
  }
}

/** Retenção de dados (LGPD): elimina evidências, tentativas e logs antigos conforme a política de cada empresa */
export async function retention() {
  const companies = await many('SELECT id, retention_evidence_days, retention_attempts_days, retention_logs_days FROM companies');
  let files = 0;
  for (const c of companies) {
    const old = await many(`SELECT evidence_path FROM punches WHERE company_id=$1 AND evidence_path IS NOT NULL AND punched_at < now() - ($2 || ' days')::interval`, [c.id, c.retention_evidence_days]);
    for (const p of old) { await deleteFile(p.evidence_path); files++; }
    await q(`DELETE FROM punch_attempts WHERE company_id=$1 AND created_at < now() - ($2 || ' days')::interval`, [c.id, c.retention_attempts_days]);
    await q(`DELETE FROM access_logs WHERE company_id=$1 AND created_at < now() - ($2 || ' days')::interval`, [c.id, c.retention_logs_days]);
    await q(`DELETE FROM notifications WHERE company_id=$1 AND created_at < now() - interval '180 days'`, [c.id]);
    // Biometria de funcionários desligados: eliminada 30 dias após a desativação (finalidade encerrada)
    await q(`DELETE FROM face_templates t USING employees e
              WHERE t.employee_id=e.id AND t.company_id=$1 AND NOT e.active AND e.updated_at < now() - interval '30 days'`, [c.id]);
    await q(`UPDATE employees SET face_enrolled_at=NULL WHERE company_id=$1 AND NOT active AND face_enrolled_at IS NOT NULL
              AND updated_at < now() - interval '30 days'`, [c.id]);
  }
  await q(`DELETE FROM sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days'`);
  await q(`DELETE FROM challenges WHERE expires_at < now() - interval '1 day'`);
  return { files };
}

export function startScheduler() {
  const safe = (name, fn) => async () => { try { await fn(); } catch (e) { console.error(`[job:${name}]`, e.message); } };
  const t1 = setInterval(safe('alerts', journeyAlerts), 5 * 60_000);
  const t2 = setInterval(safe('hourly', async () => {
    const now = new Date();
    if (now.getUTCHours() === 3) await retention();
    if (config.backupEnabled && now.getUTCHours() === config.backupHourUtc) await runBackup();
    if (now.getUTCDay() === 1 && now.getUTCHours() === 11) await hourBankAlerts();
  }), 60 * 60_000);
  setTimeout(safe('alerts', journeyAlerts), 20_000);
  return () => { clearInterval(t1); clearInterval(t2); };
}

export { pool };
