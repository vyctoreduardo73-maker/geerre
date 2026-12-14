// Dashboard em tempo real e relatórios gerenciais.
import { Router } from 'express';
import { many, one } from '../db.js';
import { requireCompany, requireRole, employeeScope } from '../middleware/auth.js';
import { bad, forbidden } from '../lib/http.js';
import { computeTimesheets, loadCompany, hourBank } from '../lib/timesheet.js';
import { zoned, addDays, minToHhmm, isDate, monthBounds, localToUtc } from '../lib/time.js';
import { exportTable } from '../lib/exporters.js';
import { PUNCH_LABELS, expectedFor } from '../lib/journey.js';

const r = Router();
const staff = [requireRole('superadmin', 'company_admin', 'manager'), requireCompany];

async function managerReportsAllowed(req) {
  if (req.user.role !== 'manager') return;
  const c = await one('SELECT manager_permissions FROM companies WHERE id=$1', [req.companyId]);
  if (c.manager_permissions?.view_reports === false) throw forbidden('Gestores sem permissão para relatórios.');
}

async function scopedEmployees(req, { includeInactive = false } = {}) {
  const scope = employeeScope(req, 'e', 2);
  const params = [req.companyId, ...scope.params];
  let where = `e.company_id=$1 AND ${scope.sql}`;
  if (!includeInactive) where += ' AND e.active';
  for (const [k, col] of [['employee_id', 'e.id'], ['department_id', 'e.department_id'], ['branch_id', 'e.branch_id']]) {
    if (req.query[k]) { params.push(String(req.query[k])); where += ` AND ${col}=$${params.length}`; }
  }
  return many(`SELECT e.*, d.name AS department, b.name AS branch FROM employees e
    LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN branches b ON b.id=e.branch_id WHERE ${where} ORDER BY e.full_name`, params);
}

function period(req, tz) {
  const today = zoned(Date.now(), tz).date;
  const p = String(req.query.period || '');
  if (p === 'today') return { from: today, to: today };
  if (p === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  if (p === '7d') return { from: addDays(today, -6), to: today };
  if (p === '30d') return { from: addDays(today, -29), to: today };
  if (p === 'month' || (!req.query.from && !req.query.to)) return { from: `${today.slice(0, 7)}-01`, to: today };
  const from = String(req.query.from); const to = String(req.query.to);
  if (!isDate(from) || !isDate(to) || from > to) throw bad('Período inválido.');
  if (to.localeCompare(addDays(from, 400)) > 0) throw bad('Período máximo de 400 dias.');
  return { from, to };
}

// ================================================================ Dashboard
r.get('/dashboard', ...staff, async (req, res) => {
  const company = await loadCompany(req.companyId);
  const tz = company.timezone;
  const nowMs = Date.now();
  const today = zoned(nowMs, tz).date;
  const { from, to } = period(req, tz);
  const employees = await scopedEmployees(req);
  const ids = employees.map((e) => e.id);

  // ---- status em tempo real (hoje)
  const lastToday = await many(
    `SELECT DISTINCT ON (p.employee_id) p.employee_id, p.type, p.punched_at, p.location_id, p.location_name
       FROM punches p WHERE p.company_id=$1 AND p.employee_id = ANY($2::uuid[]) AND p.punched_at > now() - interval '18 hours'
        AND NOT EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id)
      ORDER BY p.employee_id, p.punched_at DESC`, [company.id, ids]);
  const lastBy = new Map(lastToday.map((p) => [p.employee_id, p]));
  const todaySheets = await computeTimesheets(company, employees, today, today, { nowMs });
  const nowMin = Math.round((nowMs - localToUtc(today, 0, tz).getTime()) / 60_000);
  const scheds = new Map((await many('SELECT * FROM schedules WHERE company_id=$1', [company.id])).map((s) => [s.id, s]));
  const live = { total: employees.length, present: 0, on_break: 0, finished: 0, absent: 0, late: 0, not_expected: 0, waiting: 0 };
  const people = [];
  for (const e of employees) {
    const day = todaySheets.get(e.id)?.days[0];
    const last = lastBy.get(e.id);
    let status = 'not_expected';
    if (last && last.type === 'exit') status = 'finished';
    else if (last && last.type === 'break_out') status = 'on_break';
    else if (last && ['entry', 'break_in'].includes(last.type)) status = 'present';
    else if (day?.workday) {
      const tol = (e.schedule_id && scheds.get(e.schedule_id)?.tolerance_min) ?? company.late_tolerance_min;
      const exp = e.schedule_id ? expectedFor(scheds.get(e.schedule_id), today) : null;
      status = exp && exp.start !== undefined && !exp.flexible && nowMin > exp.start + tol ? 'absent' : 'waiting';
    }
    if (status === 'present') live.present++;
    if (status === 'on_break') live.on_break++;
    if (status === 'finished') live.finished++;
    if (status === 'absent') live.absent++;
    if (status === 'waiting') live.waiting++;
    if (status === 'not_expected') live.not_expected++;
    if (day?.late_min > 0) live.late++;
    people.push({ id: e.id, name: e.full_name, department: e.department, branch: e.branch, status, late_min: day?.late_min || 0,
      last_type: last ? PUNCH_LABELS[last.type] : null, last_time: last ? zoned(last.punched_at, tz).time : null, location: last?.location_name || null, location_id: last?.location_id || null });
  }

  // ---- presença por unidade
  const locs = await many('SELECT id, name, lat, lng, radius_m FROM locations WHERE company_id=$1 AND active ORDER BY name', [company.id]);
  const byUnit = locs.map((l) => ({ id: l.id, name: l.name, present: people.filter((p) => p.location_id === l.id && ['present', 'on_break'].includes(p.status)).map((p) => p.name) }));

  // ---- período
  const sheets = await computeTimesheets(company, employees, from, to, { nowMs });
  const dates = new Map();
  const perEmployee = [];
  let worked = 0; let overtime = 0; let absences = 0; let lateMin = 0;
  for (const e of employees) {
    const s = sheets.get(e.id);
    worked += s.totals.worked_min; overtime += s.totals.overtime_min; absences += s.totals.absences; lateMin += s.totals.late_min;
    perEmployee.push({ name: e.full_name, late_min: s.totals.late_min, late_days: s.totals.late_days, overtime_min: s.totals.overtime_min, absences: s.totals.absences });
    for (const d of s.days) {
      const x = dates.get(d.date) || { date: d.date, present: 0, absent: 0, late: 0, overtime_min: 0, worked_min: 0 };
      if (d.punches.length) x.present++;
      if (d.absence) x.absent++;
      if (d.late_min > 0) x.late++;
      x.overtime_min += d.overtime_min; x.worked_min += d.worked_min;
      dates.set(d.date, x);
    }
  }
  const byBranch = await many(
    `SELECT coalesce(b.name, l.name, 'Sem filial') AS name, count(*)::int AS punches
       FROM punches p LEFT JOIN locations l ON l.id=p.location_id LEFT JOIN branches b ON b.id=l.branch_id
      WHERE p.company_id=$1 AND p.employee_id = ANY($2::uuid[]) AND p.work_date BETWEEN $3 AND $4
      GROUP BY 1 ORDER BY 2 DESC`, [company.id, ids, from, to]);

  // ---- comparativo mensal (últimos 6 meses)
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(`${today.slice(0, 7)}-15T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - i);
    months.push(d.toISOString().slice(0, 7));
  }
  const monthly = [];
  for (const m of months) {
    const b = monthBounds(m);
    const ms = await computeTimesheets(company, employees, b.from, b.to < today ? b.to : today, { nowMs });
    let w = 0; let o = 0; let a = 0; let l = 0;
    for (const s of ms.values()) { w += s.totals.worked_min; o += s.totals.overtime_min; a += s.totals.absences; l += s.totals.late_days; }
    monthly.push({ month: m, worked_h: Math.round(w / 6) / 10, overtime_h: Math.round(o / 6) / 10, absences: a, lates: l });
  }

  const [pendingRequests, blockedToday, suspiciousPeriod] = await Promise.all([
    one(`SELECT count(*)::int AS n FROM adjustment_requests r JOIN employees e ON e.id=r.employee_id WHERE r.company_id=$1 AND r.status IN ('pending','info_requested') AND e.id = ANY($2::uuid[])`, [company.id, ids]),
    one(`SELECT count(*)::int AS n FROM punch_attempts WHERE company_id=$1 AND created_at > $2 AND (employee_id IS NULL OR employee_id = ANY($3::uuid[]))`, [company.id, localToUtc(today, 0, tz), ids]),
    one(`SELECT count(*)::int AS n FROM punches WHERE company_id=$1 AND suspicious AND work_date BETWEEN $2 AND $3 AND employee_id = ANY($4::uuid[])`, [company.id, from, to, ids]),
  ]);

  res.json({
    period: { from, to }, server_time: new Date(nowMs).toISOString(),
    live, people, by_unit: byUnit,
    totals: { worked_min: worked, overtime_min: overtime, absences, late_min: lateMin, pending_requests: pendingRequests.n, blocked_today: blockedToday.n, suspicious: suspiciousPeriod.n },
    daily: [...dates.values()].sort((a, b) => a.date.localeCompare(b.date)),
    late_by_employee: perEmployee.filter((p) => p.late_min > 0).sort((a, b) => b.late_min - a.late_min).slice(0, 10),
    overtime_by_employee: perEmployee.filter((p) => p.overtime_min > 0).sort((a, b) => b.overtime_min - a.overtime_min).slice(0, 10),
    by_branch: byBranch, monthly,
  });
});

// ================================================================ Relatórios
const fmtDate = (d) => (d ? d.split('-').reverse().join('/') : '');
const fmtTs = (ts, tz) => { const z = zoned(ts, tz); return `${fmtDate(z.date)} ${z.time}`; };
const REASON_LABELS = {
  OUT_OF_AREA: 'Fora da área', GPS_UNAVAILABLE: 'GPS indisponível', GPS_LOW_ACCURACY: 'GPS impreciso', GPS_STALE: 'GPS desatualizado', GPS_INVALID: 'GPS inválido',
  FACE_MISMATCH: 'Rosto não confere', FACE_OTHER_EMPLOYEE: 'Rosto de outro funcionário', LIVENESS_FAILED: 'Prova de vida falhou', FACE_NOT_RECOGNIZED: 'Rosto não reconhecido',
  FACE_AMBIGUOUS: 'Identificação ambígua', CHALLENGE_INVALID: 'Desafio inválido', CHALLENGE_EXPIRED: 'Desafio expirado', DUPLICATE: 'Duplicado', INVALID_SEQUENCE: 'Sequência inválida',
  DAY_CLOSED: 'Jornada encerrada', NO_SCHEDULE: 'Sem escala', NOT_SCHEDULED: 'Fora da escala', TOO_EARLY: 'Antes do horário', AFTER_SHIFT: 'Após a jornada',
  NO_LOCATION: 'Sem local vinculado', QR_INVALID: 'QR Code inválido', SUSPICIOUS_BLOCKED: 'Bloqueado por suspeita', FACE_NOT_ENROLLED: 'Sem cadastro facial',
  CAMERA_ERROR: 'Erro de câmera', EMPLOYEE_INACTIVE: 'Funcionário inativo', LOCATION_NOT_ALLOWED: 'Local não autorizado',
};

export const REPORTS = {
  employee: 'Ponto por funcionário', presence: 'Geral de presença', absences: 'Faltas', lates: 'Atrasos', overtime: 'Horas extras',
  hour_bank: 'Banco de horas', branch: 'Registros por filial', out_of_area: 'Tentativas fora da localização', suspicious: 'Registros suspeitos',
  changes: 'Alterações realizadas (auditoria)', productivity: 'Indicadores de jornada (produtividade)',
};

async function buildReport(req, type) {
  const company = await loadCompany(req.companyId);
  const tz = company.timezone;
  const { from, to } = period(req, tz);
  const employees = await scopedEmployees(req, { includeInactive: true });
  const ids = employees.map((e) => e.id);
  const base = { title: `Relatório: ${REPORTS[type]}`, subtitle: `${company.name} · Período ${fmtDate(from)} a ${fmtDate(to)}`, filename: `relatorio-${type}-${from}-${to}`, footer: company.name };
  const needSheets = ['employee', 'presence', 'absences', 'lates', 'overtime', 'productivity'].includes(type);
  const sheets = needSheets ? await computeTimesheets(company, employees, from, to) : null;

  switch (type) {
    case 'employee': {
      const rows = [];
      for (const e of employees) for (const d of sheets.get(e.id).days) {
        if (!d.punches.length && !d.absence && !d.workday) continue;
        rows.push({ name: e.full_name, date: fmtDate(d.date), punches: d.punches.map((p) => `${p.time} ${PUNCH_LABELS[p.type].split(' ')[0]}`).join(', '),
          expected: minToHhmm(d.expected_min), worked: minToHhmm(d.worked_min), overtime: minToHhmm(d.overtime_min), late: minToHhmm(d.late_min), balance: minToHhmm(d.balance_min), occ: d.occurrences.join('; ') });
      }
      return { ...base, rows, columns: [{ key: 'name', label: 'Funcionário', width: 16 }, { key: 'date', label: 'Data', width: 8 }, { key: 'punches', label: 'Marcações', width: 26 },
        { key: 'expected', label: 'Previsto', width: 6 }, { key: 'worked', label: 'Trabalhado', width: 7 }, { key: 'overtime', label: 'Extras', width: 6 }, { key: 'late', label: 'Atraso', width: 6 },
        { key: 'balance', label: 'Saldo', width: 6 }, { key: 'occ', label: 'Ocorrências', width: 20 }] };
    }
    case 'presence': case 'productivity': {
      const rows = employees.map((e) => {
        const s = sheets.get(e.id); const t = s.totals;
        const workdays = s.days.filter((d) => d.workday && d.date < zoned(Date.now(), tz).date).length;
        const presentDays = s.days.filter((d) => d.workday && d.punches.length).length;
        return { name: e.full_name, department: e.department || '', workdays, present: presentDays, absences: t.absences, late_days: t.late_days,
          assiduity: workdays ? `${Math.round(((workdays - t.absences) / workdays) * 100)}%` : '-',
          punctuality: presentDays ? `${Math.round(((presentDays - t.late_days) / presentDays) * 100)}%` : '-',
          avg: presentDays ? minToHhmm(t.worked_min / presentDays) : '-', worked: minToHhmm(t.worked_min), expected: minToHhmm(t.expected_min),
          fulfilment: t.expected_min ? `${Math.round((t.worked_min / t.expected_min) * 100)}%` : '-' };
      });
      const columns = type === 'presence'
        ? [{ key: 'name', label: 'Funcionário', width: 20 }, { key: 'department', label: 'Departamento', width: 12 }, { key: 'workdays', label: 'Dias previstos', width: 8 },
          { key: 'present', label: 'Dias presentes', width: 8 }, { key: 'absences', label: 'Faltas', width: 6 }, { key: 'late_days', label: 'Dias c/ atraso', width: 8 }, { key: 'assiduity', label: 'Assiduidade', width: 8 }]
        : [{ key: 'name', label: 'Funcionário', width: 20 }, { key: 'department', label: 'Departamento', width: 12 }, { key: 'assiduity', label: 'Assiduidade', width: 8 },
          { key: 'punctuality', label: 'Pontualidade', width: 8 }, { key: 'avg', label: 'Média diária', width: 8 }, { key: 'expected', label: 'Previsto', width: 8 },
          { key: 'worked', label: 'Trabalhado', width: 8 }, { key: 'fulfilment', label: 'Cumprimento', width: 8 }];
      return { ...base, rows, columns, subtitle: type === 'productivity' ? `${base.subtitle} · Baseado exclusivamente em indicadores de jornada (sem monitoramento de atividades)` : base.subtitle };
    }
    case 'absences': case 'lates': case 'overtime': {
      const rows = [];
      for (const e of employees) for (const d of sheets.get(e.id).days) {
        if (type === 'absences' && d.absence) rows.push({ name: e.full_name, department: e.department || '', date: fmtDate(d.date), value: minToHhmm(d.expected_min), occ: d.occurrences.join('; ') });
        if (type === 'lates' && (d.late_min > 0 || d.early_leave_min > 0)) rows.push({ name: e.full_name, department: e.department || '', date: fmtDate(d.date), value: minToHhmm(d.late_min), early: minToHhmm(d.early_leave_min), occ: d.occurrences.join('; ') });
        if (type === 'overtime' && d.overtime_min > 0) {
          const pct = d.workday ? company.overtime_rules.weekday_pct : company.overtime_rules.sunday_holiday_pct;
          rows.push({ name: e.full_name, department: e.department || '', date: fmtDate(d.date), value: minToHhmm(d.overtime_min), pct: `${pct}%`, occ: d.occurrences.join('; ') });
        }
      }
      const total = rows.length;
      const cols = [{ key: 'name', label: 'Funcionário', width: 18 }, { key: 'department', label: 'Departamento', width: 12 }, { key: 'date', label: 'Data', width: 8 },
        { key: 'value', label: type === 'absences' ? 'Horas previstas' : type === 'lates' ? 'Atraso' : 'Horas extras', width: 8 }];
      if (type === 'lates') cols.push({ key: 'early', label: 'Saída antecipada', width: 8 });
      if (type === 'overtime') cols.push({ key: 'pct', label: 'Adicional', width: 6 });
      cols.push({ key: 'occ', label: 'Ocorrências', width: 24 });
      return { ...base, rows, columns: cols, summary: [['Total de ocorrências', String(total)]] };
    }
    case 'hour_bank': {
      const rows = [];
      for (const e of employees) {
        const bank = await hourBank(company, e, to < zoned(Date.now(), tz).date ? to : zoned(Date.now(), tz).date);
        rows.push({ name: e.full_name, registration: e.registration, department: e.department || '', initial: minToHhmm(bank.initial_min), balance: minToHhmm(bank.balance_min),
          status: bank.balance_min > 0 ? 'Positivo' : bank.balance_min < 0 ? 'Negativo' : 'Zerado' });
      }
      return { ...base, rows, subtitle: `${company.name} · Saldo acumulado até ${fmtDate(to)}`, columns: [{ key: 'name', label: 'Funcionário', width: 20 }, { key: 'registration', label: 'Matrícula', width: 8 },
        { key: 'department', label: 'Departamento', width: 12 }, { key: 'initial', label: 'Saldo inicial', width: 8 }, { key: 'balance', label: 'Saldo atual', width: 8 }, { key: 'status', label: 'Situação', width: 8 }] };
    }
    case 'branch': {
      const rows = await many(`SELECT coalesce(b.name,'Sem filial') AS branch, coalesce(l.name, p.location_name, '-') AS location, count(*)::int AS punches,
          count(DISTINCT p.employee_id)::int AS employees, count(*) FILTER (WHERE p.suspicious)::int AS suspicious
        FROM punches p LEFT JOIN locations l ON l.id=p.location_id LEFT JOIN branches b ON b.id=l.branch_id
        WHERE p.company_id=$1 AND p.work_date BETWEEN $2 AND $3 AND p.employee_id = ANY($4::uuid[]) GROUP BY 1,2 ORDER BY 1,2`, [company.id, from, to, ids]);
      return { ...base, rows, columns: [{ key: 'branch', label: 'Filial', width: 14 }, { key: 'location', label: 'Local', width: 16 }, { key: 'punches', label: 'Registros', width: 8 },
        { key: 'employees', label: 'Funcionários', width: 8 }, { key: 'suspicious', label: 'Suspeitos', width: 8 }] };
    }
    case 'out_of_area': case 'suspicious': {
      const attempts = await many(`SELECT a.*, e.full_name, l.name AS location FROM punch_attempts a LEFT JOIN employees e ON e.id=a.employee_id LEFT JOIN locations l ON l.id=a.location_id
        WHERE a.company_id=$1 AND a.created_at BETWEEN $2 AND $3 AND (a.employee_id IS NULL OR a.employee_id = ANY($4::uuid[]))
          AND ${type === 'out_of_area' ? "a.reason_code='OUT_OF_AREA'" : "(a.suspicious OR a.reason_code IN ('FACE_OTHER_EMPLOYEE','LIVENESS_FAILED','SUSPICIOUS_BLOCKED','FACE_MISMATCH'))"}
        ORDER BY a.created_at DESC LIMIT 5000`, [company.id, localToUtc(from, 0, tz), localToUtc(addDays(to, 1), 0, tz), ids]);
      const rows = attempts.map((a) => ({ when: fmtTs(a.created_at, tz), name: a.full_name || '(não identificado)', kind: 'Tentativa bloqueada', reason: REASON_LABELS[a.reason_code] || a.reason_code,
        location: a.location || '', distance: a.distance_m != null ? `${Math.round(a.distance_m)} m` : '', coords: a.lat ? `${a.lat.toFixed(5)}, ${a.lng.toFixed(5)}` : '',
        details: [...(a.details?.suspicious || []), ...(a.details?.reasons || [])].join('; '), ip: a.ip || '' }));
      if (type === 'suspicious') {
        const punches = await many(`SELECT p.*, e.full_name FROM punches p JOIN employees e ON e.id=p.employee_id WHERE p.company_id=$1 AND p.suspicious AND p.work_date BETWEEN $2 AND $3
          AND p.employee_id = ANY($4::uuid[]) ORDER BY p.punched_at DESC`, [company.id, from, to, ids]);
        rows.unshift(...punches.map((p) => ({ when: fmtTs(p.punched_at, tz), name: p.full_name, kind: `Registro aceito (${PUNCH_LABELS[p.type]})`, reason: 'Indícios de falsificação',
          location: p.location_name || '', distance: p.distance_m != null ? `${Math.round(p.distance_m)} m` : '', coords: p.lat ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : '',
          details: (p.suspicion_reasons || []).join('; '), ip: p.ip || '' })));
      }
      return { ...base, rows, columns: [{ key: 'when', label: 'Data/hora', width: 10 }, { key: 'name', label: 'Funcionário', width: 14 }, { key: 'kind', label: 'Tipo', width: 12 },
        { key: 'reason', label: 'Motivo', width: 12 }, { key: 'location', label: 'Local', width: 10 }, { key: 'distance', label: 'Distância', width: 6 }, { key: 'coords', label: 'Coordenadas', width: 12 },
        { key: 'details', label: 'Detalhes', width: 22 }] };
    }
    case 'changes': {
      if (!['company_admin', 'superadmin'].includes(req.user.role)) throw forbidden();
      const logs = await many(`SELECT * FROM audit_logs WHERE company_id=$1 AND created_at BETWEEN $2 AND $3 ORDER BY id DESC LIMIT 5000`,
        [company.id, localToUtc(from, 0, tz), localToUtc(addDays(to, 1), 0, tz)]);
      const rows = logs.map((l) => ({ when: fmtTs(l.created_at, tz), user: l.user_name || 'Sistema', action: l.action, entity: l.entity, id: l.entity_id || '', ip: l.ip || '',
        diff: diffText(l.before, l.after) }));
      return { ...base, rows, columns: [{ key: 'when', label: 'Data/hora', width: 10 }, { key: 'user', label: 'Usuário', width: 12 }, { key: 'action', label: 'Ação', width: 12 },
        { key: 'entity', label: 'Entidade', width: 10 }, { key: 'id', label: 'ID', width: 12 }, { key: 'diff', label: 'Alterações', width: 34 }, { key: 'ip', label: 'IP', width: 8 }] };
    }
    default: throw bad('Relatório inexistente.');
  }
}

function diffText(before, after) {
  if (!before || !after) return after ? Object.keys(after).slice(0, 6).join(', ') : '';
  const out = [];
  for (const k of Object.keys(after)) {
    if (['updated_at', 'created_at'].includes(k)) continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out.push(`${k}: ${JSON.stringify(before[k])} → ${JSON.stringify(after[k])}`.slice(0, 120));
  }
  return out.join('; ');
}

r.get('/reports', ...staff, (_req, res) => res.json(Object.entries(REPORTS).map(([id, name]) => ({ id, name }))));

r.get('/reports/:type', ...staff, async (req, res) => {
  await managerReportsAllowed(req);
  if (!REPORTS[req.params.type]) throw bad('Relatório inexistente.');
  const rep = await buildReport(req, req.params.type);
  const fmt = String(req.query.format || 'json');
  if (fmt === 'json') return res.json(rep);
  if (!['pdf', 'xlsx', 'csv'].includes(fmt)) throw bad('Formato inválido.');
  await exportTable(res, fmt, rep);
});

export default r;
