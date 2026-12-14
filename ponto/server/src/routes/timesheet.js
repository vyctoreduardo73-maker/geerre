// Espelho de ponto, exportação e assinatura eletrônica.
import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { requireCompany, assertEmployeeAccess } from '../middleware/auth.js';
import { parse, bad, forbidden } from '../lib/http.js';
import { computeTimesheets, loadCompany, hourBank } from '../lib/timesheet.js';
import { monthBounds, minToHhmm, zoned, isDate } from '../lib/time.js';
import { sha256, verifyPassword } from '../lib/crypto.js';
import { exportTable } from '../lib/exporters.js';
import { audit } from '../lib/audit.js';

const r = Router();

async function build(req, query = req.query) {
  const employeeId = String(query.employee_id || req.user.employee_id || '');
  if (!employeeId) throw bad('Informe o funcionário.');
  const employee = await assertEmployeeAccess(req, employeeId);
  const company = await loadCompany(req.companyId);
  let from; let to; let month = null;
  if (query.month) {
    if (!/^\d{4}-\d{2}$/.test(String(query.month))) throw bad('Mês inválido.');
    month = String(query.month);
    ({ from, to } = monthBounds(month));
  } else {
    from = String(query.from || ''); to = String(query.to || '');
    if (!isDate(from) || !isDate(to) || from > to) throw bad('Período inválido.');
  }
  const map = await computeTimesheets(company, [employee], from, to);
  const sheet = map.get(employee.id);
  const today = zoned(Date.now(), company.timezone).date;
  const bank = await hourBank(company, employee, to < today ? to : today);
  const signature = month ? await one('SELECT signed_at, data_hash, ip FROM timesheet_signatures WHERE employee_id=$1 AND month=$2', [employee.id, month]) : null;
  const schedule = employee.schedule_id ? await one('SELECT name FROM schedules WHERE id=$1', [employee.schedule_id]) : null;
  return { employee, company, from, to, month, sheet, bank, signature, schedule };
}

const pick = (d, t) => d.punches.filter((p) => p.type === t).map((p) => p.time).join(' / ');

function rowsOf(sheet) {
  return sheet.days.map((d) => ({
    date: d.date.split('-').reverse().join('/'),
    weekday: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][new Date(`${d.date}T12:00:00Z`).getUTCDay()],
    entry: pick(d, 'entry'), break_out: pick(d, 'break_out'), break_in: pick(d, 'break_in'), exit: pick(d, 'exit'),
    expected: minToHhmm(d.expected_min), worked: minToHhmm(d.worked_min), overtime: d.overtime_min ? minToHhmm(d.overtime_min) : '',
    late: d.late_min ? minToHhmm(d.late_min) : '', balance: d.balance_min ? minToHhmm(d.balance_min) : '',
    occurrences: d.occurrences.join('; '),
  }));
}

r.get('/', requireCompany, async (req, res) => {
  const { employee, from, to, month, sheet, bank, signature, schedule } = await build(req);
  res.json({
    employee: { id: employee.id, full_name: employee.full_name, registration: employee.registration, schedule: schedule?.name || null },
    from, to, month, days: sheet.days, totals: sheet.totals, hour_bank: bank, signature,
  });
});

r.get('/export.:fmt', requireCompany, async (req, res) => {
  const fmt = req.params.fmt;
  if (!['pdf', 'xlsx', 'csv'].includes(fmt)) throw bad('Formato inválido.');
  const { employee, company, from, to, sheet, bank, signature, schedule } = await build(req);
  const t = sheet.totals;
  await exportTable(res, fmt, {
    title: `Espelho de Ponto — ${employee.full_name}`,
    subtitle: `${company.name} (CNPJ ${company.cnpj}) · Matrícula ${employee.registration} · Escala: ${schedule?.name || 'não definida'} · Período ${from.split('-').reverse().join('/')} a ${to.split('-').reverse().join('/')}`,
    filename: `espelho-${employee.registration}-${from}-${to}`,
    columns: [
      { key: 'date', label: 'Data', width: 9 }, { key: 'weekday', label: 'Dia', width: 5 }, { key: 'entry', label: 'Entrada', width: 8 },
      { key: 'break_out', label: 'Saída int.', width: 8 }, { key: 'break_in', label: 'Retorno', width: 8 }, { key: 'exit', label: 'Saída', width: 8 },
      { key: 'expected', label: 'Previsto', width: 7 }, { key: 'worked', label: 'Trabalhado', width: 8 }, { key: 'overtime', label: 'Extras', width: 7 },
      { key: 'late', label: 'Atraso', width: 7 }, { key: 'balance', label: 'Saldo', width: 7 }, { key: 'occurrences', label: 'Ocorrências', width: 26 },
    ],
    rows: rowsOf(sheet),
    summary: [
      ['Horas previstas', minToHhmm(t.expected_min)], ['Horas trabalhadas', minToHhmm(t.worked_min)], ['Horas extras', minToHhmm(t.overtime_min)],
      ['Atrasos', minToHhmm(t.late_min)], ['Saídas antecipadas', minToHhmm(t.early_leave_min)], ['Débitos', minToHhmm(t.debit_min)],
      ['Faltas', String(t.absences)], ['Saldo do período', minToHhmm(t.balance_min)], ['Banco de horas acumulado', minToHhmm(bank.balance_min)],
    ],
    signature: signature
      ? `Assinado eletronicamente pelo funcionário em ${new Date(signature.signed_at).toLocaleString('pt-BR', { timeZone: company.timezone })} (IP ${signature.ip}). Hash do conteúdo: ${signature.data_hash}`
      : 'Documento ainda não assinado pelo funcionário.',
    footer: `${company.name} — Espelho de ponto`,
  });
});

/** Assinatura eletrônica do espelho mensal pelo próprio funcionário (reconfirmação de senha) */
r.post('/sign', requireCompany, async (req, res) => {
  const { month, password } = parse(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), password: z.string().min(1) }), req.body);
  if (!req.user.employee_id) throw forbidden('Somente o próprio funcionário pode assinar o espelho.');
  const u = await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await verifyPassword(password, u.password_hash))) throw bad('Senha incorreta.', 'INVALID_PASSWORD');
  const { employee, company, sheet } = await build(req, { employee_id: req.user.employee_id, month });
  const currentMonth = zoned(Date.now(), company.timezone).date.slice(0, 7);
  if (month > currentMonth) throw bad('Não é possível assinar meses futuros.');
  if (await one('SELECT 1 FROM timesheet_signatures WHERE employee_id=$1 AND month=$2', [employee.id, month])) throw bad('Espelho deste mês já foi assinado.', 'ALREADY_SIGNED');
  const canonical = JSON.stringify({ employee: employee.id, month, days: sheet.days.map((d) => ({ d: d.date, p: d.punches.map((p) => [p.type, p.punched_at, p.protocol]), w: d.worked_min, b: d.balance_min })), totals: sheet.totals });
  const hash = sha256(canonical);
  const sig = await one(`INSERT INTO timesheet_signatures(company_id, employee_id, month, data_hash, signed_by, ip, user_agent) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.companyId, employee.id, month, hash, req.user.id, req.ip, (req.get('user-agent') || '').slice(0, 300)]);
  await audit(req, { action: 'timesheet_signed', entity: 'employee', entityId: employee.id, after: { month, hash } });
  res.status(201).json(sig);
});

export { rowsOf };
export default r;
