// Motor de cálculo de jornada (puro, sem acesso a banco).
import { hhmmToMin, daysBetween, weekdayOf, localToUtc } from './time.js';

export const PUNCH_TYPES = ['entry', 'break_out', 'break_in', 'exit'];
export const PUNCH_LABELS = { entry: 'Entrada', break_out: 'Saída para intervalo', break_in: 'Retorno do intervalo', exit: 'Saída' };
const IN_TYPES = new Set(['entry', 'break_in']);

function shiftFrom(def) {
  if (!def) return null;
  const start = hhmmToMin(def.start);
  let end = hhmmToMin(def.end);
  if (start === null || end === null) return null;
  if (end <= start) end += 1440; // turno noturno atravessa a meia-noite
  let breakStart = hhmmToMin(def.break_start);
  let breakEnd = hhmmToMin(def.break_end);
  let breakMin = Number(def.break_min) || 0;
  if (breakStart !== null && breakEnd !== null) {
    if (breakStart < start) breakStart += 1440;
    if (breakEnd < breakStart) breakEnd += 1440;
    breakMin = breakEnd - breakStart;
  }
  return { start, end, breakStart, breakEnd, breakMin, expectedMin: Math.max(0, end - start - breakMin) };
}

/**
 * Jornada prevista para uma data.
 * @returns {{workday:boolean, flexible:boolean, start?, end?, breakMin, expectedMin, reason?:string, holiday?:string}}
 */
export function expectedFor(schedule, date, holidays = new Map()) {
  if (!schedule) return { workday: false, flexible: false, expectedMin: 0, breakMin: 0, reason: 'Sem escala' };
  const c = schedule.config || {};
  let res = null;
  switch (schedule.type) {
    case 'weekly': {
      const def = c.days?.[weekdayOf(date)] ?? c.days?.[String(weekdayOf(date))];
      const s = shiftFrom(def);
      res = s ? { workday: true, flexible: false, ...s } : { workday: false, flexible: false, expectedMin: 0, breakMin: 0, reason: 'Folga' };
      break;
    }
    case '12x36': {
      const anchor = c.anchor_date || '2024-01-01';
      const on = ((daysBetween(anchor, date) % 2) + 2) % 2 === 0;
      const s = shiftFrom({ start: c.start, end: c.end, break_min: c.break_min });
      res = on && s ? { workday: true, flexible: false, ...s } : { workday: false, flexible: false, expectedMin: 0, breakMin: 0, reason: 'Folga (12x36)' };
      break;
    }
    case 'flexible': {
      const days = c.days || [1, 2, 3, 4, 5];
      const on = days.includes(weekdayOf(date));
      res = on
        ? { workday: true, flexible: true, expectedMin: Number(c.daily_minutes) || 480, breakMin: Number(c.break_min) || 60,
            start: hhmmToMin(c.window_start || '00:00'), end: hhmmToMin(c.window_end || '23:59') }
        : { workday: false, flexible: true, expectedMin: 0, breakMin: 0, reason: 'Folga' };
      break;
    }
    case 'custom': {
      const cycle = c.cycle || [];
      if (!cycle.length) { res = { workday: false, flexible: false, expectedMin: 0, breakMin: 0, reason: 'Escala sem ciclo' }; break; }
      const idx = ((daysBetween(c.cycle_start || '2024-01-01', date) % cycle.length) + cycle.length) % cycle.length;
      const s = shiftFrom(cycle[idx]);
      res = s ? { workday: true, flexible: false, ...s } : { workday: false, flexible: false, expectedMin: 0, breakMin: 0, reason: 'Folga' };
      break;
    }
    default:
      res = { workday: false, flexible: false, expectedMin: 0, breakMin: 0, reason: 'Escala inválida' };
  }
  if (holidays.has(date)) {
    return { ...res, workday: false, expectedMin: 0, holiday: holidays.get(date), reason: `Feriado: ${holidays.get(date)}`, scheduledWorkday: res.workday };
  }
  return res;
}

/** Próximos tipos de registro válidos dada a sequência do dia */
export function nextAllowedTypes(dayPunches, { allowMultipleShifts = false, hasBreak = true } = {}) {
  const last = dayPunches[dayPunches.length - 1];
  if (!last) return ['entry'];
  switch (last.type) {
    case 'entry': return hasBreak ? ['break_out', 'exit'] : ['exit', 'break_out'];
    case 'break_out': return ['break_in'];
    case 'break_in': return ['exit', 'break_out'];
    case 'exit': return allowMultipleShifts ? ['entry'] : [];
    default: return [];
  }
}

/**
 * Calcula um dia de trabalho.
 * @param {object} p
 * @param {string} p.date             data de trabalho (YYYY-MM-DD)
 * @param {object} p.expected         retorno de expectedFor
 * @param {Array} p.punches           registros efetivos (não anulados) ordenados [{type, punched_at}]
 * @param {string} p.tz
 * @param {number} p.tolerance        tolerância diária (min)
 * @param {boolean} p.excused         abonado (atestado aprovado)
 * @param {string} p.today            data local de hoje
 * @param {number} p.nowMs
 */
export function computeDay({ date, expected, punches, tz, tolerance = 10, excused = false, today, nowMs = Date.now() }) {
  const base = localToUtc(date, 0, tz).getTime();
  const toMin = (p) => Math.round((new Date(p.punched_at).getTime() - base) / 60_000);
  const sorted = [...punches].sort((a, b) => new Date(a.punched_at) - new Date(b.punched_at));
  const occurrences = [];

  let worked = 0;
  let openAt = null;
  let firstIn = null;
  let lastOut = null;
  let breakTaken = 0;
  let lastOutAt = null;
  for (const p of sorted) {
    const m = toMin(p);
    if (IN_TYPES.has(p.type)) {
      if (openAt === null) {
        if (p.type === 'break_in' && lastOutAt !== null) breakTaken += m - lastOutAt;
        openAt = m;
        if (firstIn === null) firstIn = m;
      }
    } else if (openAt !== null) {
      worked += m - openAt;
      openAt = null;
      lastOut = m;
      lastOutAt = m;
    }
  }
  const isPast = date < today;
  const isToday = date === today;
  let incomplete = false;
  if (openAt !== null) {
    if (isToday) {
      worked += Math.max(0, Math.round((nowMs - base) / 60_000) - openAt); // parcial em andamento
    } else {
      incomplete = true;
      occurrences.push('Registro incompleto (falta saída)');
    }
  }

  const res = {
    date,
    expected_min: expected.expectedMin || 0,
    worked_min: Math.max(0, worked),
    late_min: 0,
    early_leave_min: 0,
    overtime_min: 0,
    debit_min: 0,
    balance_min: 0,
    absence: false,
    excused,
    incomplete,
    in_progress: isToday && openAt !== null,
    workday: expected.workday,
    occurrences,
  };

  if (expected.holiday) occurrences.push(`Feriado: ${expected.holiday}`);
  else if (!expected.workday && expected.reason) occurrences.push(expected.reason);

  const dayEnded = isPast || (isToday && expected.workday && expected.end !== undefined &&
    Math.round((nowMs - base) / 60_000) > expected.end && openAt === null);

  if (!expected.workday) {
    // trabalho em folga/feriado = hora extra integral
    if (res.worked_min > 0) {
      res.overtime_min = res.worked_min;
      res.balance_min = res.worked_min;
      occurrences.push('Trabalho em dia sem jornada prevista');
    }
    return res;
  }

  if (sorted.length === 0) {
    if (excused) { occurrences.push('Ausência abonada (atestado/justificativa)'); return res; }
    if (dayEnded || isPast) {
      res.absence = true;
      res.debit_min = res.expected_min;
      res.balance_min = -res.expected_min;
      occurrences.push('Falta');
    }
    return res;
  }

  if (!expected.flexible && firstIn !== null && expected.start !== undefined) {
    const late = firstIn - expected.start;
    if (late > tolerance) { res.late_min = late; occurrences.push(`Atraso de ${late} min`); }
  }
  if (!expected.flexible && lastOut !== null && openAt === null && expected.end !== undefined && (isPast || dayEnded || sorted[sorted.length - 1].type === 'exit')) {
    const early = expected.end - lastOut;
    if (early > tolerance) { res.early_leave_min = early; occurrences.push(`Saída antecipada de ${early} min`); }
  }
  if (expected.breakMin > 0 && sorted.some((p) => p.type === 'break_in') && breakTaken > 0 && breakTaken < expected.breakMin - tolerance) {
    occurrences.push(`Intervalo menor que o previsto (${breakTaken} min)`);
  }

  if (!res.in_progress && (isPast || dayEnded || sorted[sorted.length - 1].type === 'exit')) {
    const diff = res.worked_min - res.expected_min;
    if (excused && diff < 0) {
      occurrences.push('Débito abonado (atestado/justificativa)');
    } else if (Math.abs(diff) > tolerance) {
      res.balance_min = diff;
      if (diff > 0) { res.overtime_min = diff; occurrences.push(`Hora extra de ${diff} min`); }
      else res.debit_min = -diff;
    }
  }
  return res;
}

export function sumDays(days) {
  const t = { expected_min: 0, worked_min: 0, late_min: 0, early_leave_min: 0, overtime_min: 0, debit_min: 0, balance_min: 0, absences: 0, late_days: 0 };
  for (const d of days) {
    for (const k of ['expected_min', 'worked_min', 'late_min', 'early_leave_min', 'overtime_min', 'debit_min', 'balance_min']) t[k] += d[k] || 0;
    if (d.absence) t.absences++;
    if (d.late_min > 0) t.late_days++;
  }
  return t;
}
