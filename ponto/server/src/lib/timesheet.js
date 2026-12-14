// Serviço de espelho de ponto: carrega dados do banco e aplica o motor de jornada.
import { many, one } from '../db.js';
import { expectedFor, computeDay, sumDays } from './journey.js';
import { zoned, dateRange, addDays } from './time.js';

export async function loadCompany(companyId) {
  return one('SELECT * FROM companies WHERE id=$1', [companyId]);
}

export async function holidaysMap(companyId, from, to) {
  const rows = await many('SELECT date, name, branch_id FROM holidays WHERE company_id=$1 AND date BETWEEN $2 AND $3', [companyId, from, to]);
  return rows;
}
function holidaysFor(rows, branchId) {
  const m = new Map();
  for (const h of rows) if (!h.branch_id || h.branch_id === branchId) m.set(h.date, h.name);
  return m;
}

/** Registros efetivos (originais não anulados + inclusões aprovadas) */
export async function effectivePunches(companyId, employeeIds, from, to) {
  if (!employeeIds.length) return [];
  return many(
    `SELECT p.id, p.employee_id, p.type, p.punched_at, p.work_date, p.source, p.location_name, p.lat, p.lng,
            p.distance_m, p.protocol, p.suspicious, p.suspicion_reasons, p.evidence_path IS NOT NULL AS has_evidence
       FROM punches p
      WHERE p.company_id=$1 AND p.employee_id = ANY($2::uuid[]) AND p.work_date BETWEEN $3 AND $4
        AND NOT EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id)
      ORDER BY p.punched_at`,
    [companyId, employeeIds, from, to],
  );
}

async function excusedDates(companyId, employeeIds, from, to) {
  const rows = await many(
    `SELECT employee_id, date_from, date_to FROM documents
      WHERE company_id=$1 AND employee_id = ANY($2::uuid[]) AND status='approved'
        AND kind IN ('medical','justification') AND date_from IS NOT NULL
        AND date_from <= $4 AND coalesce(date_to, date_from) >= $3`,
    [companyId, employeeIds, from, to],
  );
  const map = new Map();
  for (const r of rows) {
    const set = map.get(r.employee_id) || new Set();
    for (const d of dateRange(r.date_from, r.date_to || r.date_from)) set.add(d);
    map.set(r.employee_id, set);
  }
  return map;
}

export async function schedulesMap(companyId) {
  const rows = await many('SELECT * FROM schedules WHERE company_id=$1', [companyId]);
  return new Map(rows.map((s) => [s.id, s]));
}

/**
 * Calcula espelhos para vários funcionários de uma vez.
 * @returns Map<employeeId, {days, totals}>
 */
export async function computeTimesheets(company, employees, from, to, { nowMs = Date.now() } = {}) {
  const tz = company.timezone;
  const today = zoned(nowMs, tz).date;
  const ids = employees.map((e) => e.id);
  const [punches, hol, excused, scheds] = await Promise.all([
    effectivePunches(company.id, ids, from, to),
    holidaysMap(company.id, from, to),
    excusedDates(company.id, ids, from, to),
    schedulesMap(company.id),
  ]);
  const byEmpDay = new Map();
  for (const p of punches) {
    const k = `${p.employee_id}|${p.work_date}`;
    if (!byEmpDay.has(k)) byEmpDay.set(k, []);
    byEmpDay.get(k).push(p);
  }
  const out = new Map();
  for (const e of employees) {
    const schedule = e.schedule_id ? scheds.get(e.schedule_id) : null;
    const tolerance = schedule?.tolerance_min ?? company.late_tolerance_min;
    const hmap = holidaysFor(hol, e.branch_id);
    const days = [];
    for (const date of dateRange(from, to)) {
      if (date > today) break;
      if (e.admission_date && date < e.admission_date) continue;
      const dayPunches = byEmpDay.get(`${e.id}|${date}`) || [];
      const expected = expectedFor(schedule, date, hmap);
      const day = computeDay({ date, expected, punches: dayPunches, tz, tolerance, excused: excused.get(e.id)?.has(date) || false, today, nowMs });
      day.punches = dayPunches.map((p) => ({ ...p, time: zoned(p.punched_at, tz).time }));
      if (!schedule) day.occurrences.unshift('Funcionário sem escala');
      days.push(day);
    }
    out.set(e.id, { days, totals: sumDays(days) });
  }
  return out;
}

/** Banco de horas acumulado até uma data (inclusive) */
export async function hourBank(company, employee, until) {
  const start = [employee.admission_date, addDays(until, -365)].filter(Boolean).sort().pop();
  const map = await computeTimesheets(company, [employee], start, until);
  const sheet = map.get(employee.id);
  const rules = company.hour_bank_rules || {};
  const balance = rules.enabled === false ? 0 : sheet.totals.balance_min + (employee.hour_bank_initial_min || 0);
  return { from: start, until, balance_min: balance, initial_min: employee.hour_bank_initial_min || 0 };
}
