// Registro de ponto: valida simultaneamente identidade (face + prova de vida),
// localização (GPS + raio), escala e sequência, usando SEMPRE o relógio do servidor.
import { Router } from 'express';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { requireCompany, requireRole, assertEmployeeAccess, isAdmin } from '../middleware/auth.js';
import { parse, bad, notFound, forbidden, HttpError } from '../lib/http.js';
import { analyzeGps, nearestLocation, haversine } from '../lib/geo.js';
import { identify, distance } from '../lib/face.js';
import { expectedFor, nextAllowedTypes, PUNCH_LABELS, PUNCH_TYPES } from '../lib/journey.js';
import { zoned, localToUtc, addDays } from '../lib/time.js';
import { sha256 } from '../lib/crypto.js';
import { saveFile, decodeImageDataUrl, readFile, deleteFile } from '../lib/storage.js';
import { notify, supervisorsOf } from '../lib/notify.js';
import { audit } from '../lib/audit.js';
import { allowedLocations } from './locations.js';
import { consumeChallenge, companyTemplates, faceBody, activeConsent } from './face.js';

const r = Router();

const MIN_INTERVAL_SEC = 60;  // registros com menos de 1 min do anterior são duplicados
const OPEN_SHIFT_HOURS = 18;  // jornada aberta é continuada até este limite (turnos noturnos)

class PunchBlocked extends HttpError {
  constructor(code, message, extra = {}) { super(422, message, code, extra); }
}

async function logAttempt(ctx, err) {
  const { req, company, employee, gps, location, faceDistance, suspicious } = ctx;
  await q(`INSERT INTO punch_attempts(company_id, employee_id, user_id, reason_code, message, lat, lng, accuracy_m, distance_m, location_id,
            face_distance, suspicious, details, ip, user_agent) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
  [company.id, employee?.id || null, req.user.id, err.code, err.message, gps?.lat ?? null, gps?.lng ?? null, gps?.accuracy ?? null,
    location?.distance ?? null, location?.location?.id ?? null, faceDistance ?? null, !!(suspicious && suspicious.length),
    JSON.stringify({ suspicious: suspicious || [], ...(err.extra || {}) }), req.ip, (req.get('user-agent') || '').slice(0, 300)]);

  if (!employee) return;
  const today = zoned(Date.now(), company.timezone).date;
  const ns = company.notification_settings || {};
  const sup = await supervisorsOf(company.id, employee.id);
  if (err.code === 'OUT_OF_AREA' && ns.out_of_area !== false) {
    await notify({ companyId: company.id, userIds: sup, type: 'out_of_area', severity: 'warning', title: 'Tentativa de ponto fora da área',
      message: `${employee.full_name} tentou registrar ponto a ${Math.round(location?.distance || 0)} m do local autorizado.`, link: '/seguranca', dedupeKey: `ooa:${employee.id}:${today}` });
  }
  if (['FACE_MISMATCH', 'LIVENESS_FAILED', 'FACE_OTHER_EMPLOYEE'].includes(err.code) && ns.face_failure !== false) {
    await notify({ companyId: company.id, userIds: sup, type: 'face_failure', severity: err.code === 'FACE_OTHER_EMPLOYEE' ? 'danger' : 'warning',
      title: 'Falha no reconhecimento facial', message: `${employee.full_name}: ${err.message}`, link: '/seguranca', dedupeKey: `face:${employee.id}:${today}:${err.code}` });
  }
}

/** Último registro efetivo (não anulado) do funcionário */
async function lastPunch(c, employeeId) {
  return (await c.query(
    `SELECT p.* FROM punches p WHERE p.employee_id=$1 AND NOT EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id)
      ORDER BY p.punched_at DESC LIMIT 1`, [employeeId])).rows[0] || null;
}

/** Determina data de trabalho, registros do dia e próximos tipos permitidos */
export async function sequenceState(c, company, employee, schedule, nowMs) {
  const tz = company.timezone;
  const last = await lastPunch(c, employee.id);
  let workDate = zoned(nowMs, tz).date;
  if (last && last.type !== 'exit' && nowMs - new Date(last.punched_at).getTime() < OPEN_SHIFT_HOURS * 3_600_000) {
    workDate = last.work_date; // continua jornada aberta (ex.: turno noturno)
  }
  const dayPunches = (await c.query(
    `SELECT p.type, p.punched_at FROM punches p WHERE p.employee_id=$1 AND p.work_date=$2
        AND NOT EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id) ORDER BY p.punched_at`, [employee.id, workDate])).rows;
  const holidays = new Map((await c.query('SELECT date, name FROM holidays WHERE company_id=$1 AND date=$2 AND (branch_id IS NULL OR branch_id=$3)',
    [company.id, workDate, employee.branch_id || '00000000-0000-0000-0000-000000000000'])).rows.map((h) => [h.date, h.name]));
  const expected = expectedFor(schedule, workDate, holidays);
  const allowed = nextAllowedTypes(dayPunches, { allowMultipleShifts: company.allow_multiple_shifts, hasBreak: (expected.breakMin || 0) > 0 });
  return { workDate, dayPunches, expected, allowed, last };
}

function scheduleCheck(company, state, nowMs) {
  const { expected, dayPunches, workDate } = state;
  if (dayPunches.length > 0) return null; // jornada já iniciada: demais marcações são livres na sequência
  if (!expected.workday && !company.allow_punch_day_off) {
    return new PunchBlocked('NOT_SCHEDULED', expected.holiday
      ? `Registro não permitido: hoje é feriado (${expected.holiday}) e não há jornada prevista na sua escala.`
      : 'Registro não permitido: hoje não há jornada prevista na sua escala (folga). Procure seu gestor se precisar trabalhar.');
  }
  if (expected.workday && !expected.flexible && expected.start !== undefined) {
    const nowMin = Math.round((nowMs - localToUtc(workDate, 0, company.timezone).getTime()) / 60_000);
    if (nowMin < expected.start - company.entry_window_min) {
      const h = expected.start - company.entry_window_min;
      return new PunchBlocked('TOO_EARLY', `Entrada permitida somente a partir das ${String(Math.floor(h / 60)).padStart(2, '0')}:${String(h % 60).padStart(2, '0')}.`);
    }
    if (nowMin > expected.end) return new PunchBlocked('AFTER_SHIFT', 'O horário da sua jornada de hoje já terminou. Solicite um ajuste de ponto, se necessário.');
  }
  return null;
}

const punchBody = faceBody.extend({
  readings: z.array(z.object({
    lat: z.number(), lng: z.number(), accuracy: z.number(), timestamp: z.number().optional(),
    altitude: z.number().nullable().optional(), speed: z.number().nullable().optional(),
  })).max(10).default([]),
  gps_error: z.string().max(200).optional(),
  client_tz: z.string().max(60).optional(),
  type: z.enum(['entry', 'break_out', 'break_in', 'exit']).optional(),
  qr: z.string().max(200).optional(),
  client_request_id: z.string().max(80).optional(),
});

/**
 * Pipeline principal de registro. `employee` é null em modo quiosque (identificação 1:N).
 */
async function performPunch(req, body, { employee: givenEmployee = null, kioskLocation = null }) {
  const nowMs = Date.now(); // relógio oficial: servidor
  const company = await one('SELECT * FROM companies WHERE id=$1', [req.companyId]);
  const ctx = { req, company, employee: givenEmployee, suspicious: [] };
  const fail = async (err) => { await logAttempt(ctx, err); throw err; };

  // 1) Funcionário (modo pessoal)
  if (ctx.employee) {
    if (!ctx.employee.active) await fail(new PunchBlocked('EMPLOYEE_INACTIVE', 'Funcionário inativo.'));
    if (!ctx.employee.schedule_id) await fail(new PunchBlocked('NO_SCHEDULE', 'Você não possui escala de trabalho definida. Procure o RH para regularizar antes de registrar o ponto.'));
    if (!ctx.employee.face_enrolled_at) await fail(new PunchBlocked('FACE_NOT_ENROLLED', 'Cadastro facial não encontrado. Realize o cadastro facial antes de registrar o ponto.'));
  }

  // 2) Localização
  if (!body.readings.length) {
    await fail(new PunchBlocked('GPS_UNAVAILABLE', body.gps_error
      ? `Não foi possível obter sua localização: ${body.gps_error}. Ative o GPS e permita o acesso à localização.`
      : 'Localização indisponível. Ative o GPS e permita o acesso à localização no navegador.'));
  }
  const lastFixRow = ctx.employee ? await one(
    `SELECT lat, lng, punched_at AS at FROM punches WHERE employee_id=$1 AND lat IS NOT NULL ORDER BY punched_at DESC LIMIT 1`, [ctx.employee.id]) : null;
  const best = [...body.readings].sort((a, b) => a.accuracy - b.accuracy)[0];
  const gpsA = analyzeGps({
    readings: body.readings, serverNow: nowMs, maxAccuracy: company.max_gps_accuracy_m, clientTz: body.client_tz, companyTz: company.timezone,
    lastFix: lastFixRow ? { lat: lastFixRow.lat, lng: lastFixRow.lng, at: new Date(lastFixRow.at).getTime(), sameExact: lastFixRow.lat === best?.lat && lastFixRow.lng === best?.lng } : null,
  });
  ctx.gps = gpsA.position;
  ctx.suspicious.push(...gpsA.suspicious);
  if (gpsA.block) await fail(new PunchBlocked(gpsA.block.code, gpsA.block.message));

  let candidates;
  if (kioskLocation) candidates = [kioskLocation];
  else candidates = await allowedLocations(company.id, ctx.employee);
  if (!candidates.length) await fail(new PunchBlocked('NO_LOCATION', 'Nenhum local autorizado está vinculado a você. Procure o administrador.'));
  ctx.location = nearestLocation(candidates, ctx.gps.lat, ctx.gps.lng);
  if (ctx.location.distance > ctx.location.location.radius_m) {
    await fail(new PunchBlocked('OUT_OF_AREA', 'Registro não autorizado. Você está fora da área permitida para marcação de ponto.', {
      distance_m: Math.round(ctx.location.distance), radius_m: ctx.location.location.radius_m, location: ctx.location.location.name,
    }));
  }
  if (ctx.gps.accuracy > ctx.location.location.radius_m * 1.5) ctx.suspicious.push(`Precisão do GPS (${Math.round(ctx.gps.accuracy)} m) maior que o raio permitido`);

  // 3) QR Code complementar
  let qrVerified = false;
  if (ctx.location.location.require_qr || body.qr) {
    const [tag, locId, secret] = String(body.qr || '').split(':');
    qrVerified = tag === 'PONTOQR' && locId === ctx.location.location.id && secret === ctx.location.location.qr_secret;
    if (ctx.location.location.require_qr && !qrVerified) {
      await fail(new PunchBlocked('QR_INVALID', 'Este local exige a leitura do QR Code fixado na unidade. Escaneie o código e tente novamente.'));
    }
  }

  // 4) Prova de vida + reconhecimento facial
  const photo = decodeImageDataUrl(body.photo);
  if (!photo) await fail(new PunchBlocked('CAMERA_ERROR', 'Imagem da câmera inválida. Verifique a câmera e tente novamente.'));
  const ch = await consumeChallenge(req.user.id, 'punch', body);
  if (!ch.ok) await fail(new PunchBlocked(ch.code, ch.message, { reasons: ch.reasons }));
  const threshold = Number(company.face_threshold);
  const templates = await companyTemplates(company.id);
  const ident = identify(ch.probe, templates);

  if (!ctx.employee) {
    // quiosque: identificação automática 1:N entre os funcionários autorizados no local
    if (!ident.best || ident.best.distance > threshold) {
      ctx.faceDistance = ident.best?.distance;
      await fail(new PunchBlocked('FACE_NOT_RECOGNIZED', 'Rosto não reconhecido. Posicione-se de frente para a câmera e tente novamente.'));
    }
    if (ident.second && ident.second.distance - ident.best.distance < 0.06) {
      await fail(new PunchBlocked('FACE_AMBIGUOUS', 'Não foi possível identificar com segurança. Tente novamente com boa iluminação.'));
    }
    ctx.employee = await one('SELECT * FROM employees WHERE id=$1 AND company_id=$2', [ident.best.employee_id, company.id]);
    const permitted = (await allowedLocations(company.id, ctx.employee)).some((l) => l.id === kioskLocation.id);
    if (!permitted) await fail(new PunchBlocked('LOCATION_NOT_ALLOWED', `${ctx.employee.full_name} não está autorizado(a) a registrar ponto neste local.`));
    if (!ctx.employee.schedule_id) await fail(new PunchBlocked('NO_SCHEDULE', `${ctx.employee.full_name} não possui escala de trabalho definida.`));
  }
  const own = templates.filter((t) => t.employee_id === ctx.employee.id);
  ctx.faceDistance = own.length ? Math.min(...own.map((t) => distance(ch.probe, t.descriptor))) : null;
  if (ctx.faceDistance === null || ctx.faceDistance > threshold) {
    const other = ident.best && ident.best.employee_id !== ctx.employee.id && ident.best.distance <= threshold;
    await fail(other
      ? new PunchBlocked('FACE_OTHER_EMPLOYEE', 'Reconhecimento facial inválido: o rosto apresentado não corresponde ao seu cadastro. Tentativa registrada.')
      : new PunchBlocked('FACE_MISMATCH', 'Reconhecimento facial não confirmado. O rosto não corresponde ao cadastro. Tente novamente com boa iluminação.'));
  }
  if (ident.best && ident.best.employee_id !== ctx.employee.id && ident.best.distance < ctx.faceDistance - 0.03) {
    await fail(new PunchBlocked('FACE_OTHER_EMPLOYEE', 'Reconhecimento facial inválido: o rosto corresponde a outro funcionário. Tentativa registrada.'));
  }
  if (!(await activeConsent(ctx.employee.id))) ctx.suspicious.push('Consentimento biométrico revogado/ausente');

  if (company.block_suspicious && ctx.suspicious.length) {
    await fail(new PunchBlocked('SUSPICIOUS_BLOCKED', 'Registro bloqueado por indícios de falsificação de localização. Procure o seu gestor.', { reasons: ctx.suspicious }));
  }

  const schedule = await one('SELECT * FROM schedules WHERE id=$1', [ctx.employee.schedule_id]);
  const evidencePath = await saveFile(company.id, 'evidence', photo.buffer, photo.ext);

  // 5) Escala, sequência, duplicidade e gravação atômica
  let result;
  try {
    result = await tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ctx.employee.id]); // serializa registros do funcionário
      if (body.client_request_id) {
        const dup = (await c.query('SELECT protocol FROM punches WHERE employee_id=$1 AND client_request_id=$2', [ctx.employee.id, body.client_request_id])).rows[0];
        if (dup) throw new PunchBlocked('DUPLICATE', `Registro duplicado: esta marcação já foi registrada (protocolo ${dup.protocol}).`);
      }
      const state = await sequenceState(c, company, ctx.employee, schedule, nowMs);
      if (state.last && (nowMs - new Date(state.last.punched_at).getTime()) / 1000 < MIN_INTERVAL_SEC) {
        throw new PunchBlocked('DUPLICATE', `Registro duplicado: já existe uma marcação há menos de ${MIN_INTERVAL_SEC} segundos.`);
      }
      const schedErr = scheduleCheck(company, state, nowMs);
      if (schedErr) throw schedErr;
      if (!state.allowed.length) throw new PunchBlocked('DAY_CLOSED', 'Sua jornada de hoje já foi encerrada (saída registrada).');
      const type = body.type || state.allowed[0];
      if (!state.allowed.includes(type)) {
        throw new PunchBlocked('INVALID_SEQUENCE', `Sequência inválida: o próximo registro esperado é "${PUNCH_LABELS[state.allowed[0]]}".`, { allowed: state.allowed });
      }
      const counter = (await c.query(
        `INSERT INTO nsr_counters(company_id, last_nsr) VALUES ($1, 1)
         ON CONFLICT (company_id) DO UPDATE SET last_nsr = nsr_counters.last_nsr + 1 RETURNING last_nsr, last_hash`, [company.id])).rows[0];
      const nsr = counter.last_nsr;
      const punchedAt = new Date(nowMs);
      const protocol = `${zoned(nowMs, company.timezone).date.replace(/-/g, '')}-${String(nsr).padStart(9, '0')}-${sha256(`${company.id}${nsr}${nowMs}`).slice(0, 6).toUpperCase()}`;
      const prevHash = counter.last_hash || '0'.repeat(64);
      const hash = sha256([prevHash, company.id, ctx.employee.id, nsr, type, punchedAt.toISOString(), ctx.gps.lat, ctx.gps.lng].join('|'));
      const row = (await c.query(
        `INSERT INTO punches(company_id, employee_id, nsr, protocol, type, punched_at, work_date, source, location_id, location_name, lat, lng, accuracy_m,
            distance_m, face_distance, liveness_score, qr_verified, evidence_path, suspicious, suspicion_reasons, client_request_id, ip, user_agent, prev_hash, hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING *`,
        [company.id, ctx.employee.id, nsr, protocol, type, punchedAt, state.workDate, kioskLocation ? 'kiosk' : 'facial', ctx.location.location.id,
          ctx.location.location.name, ctx.gps.lat, ctx.gps.lng, ctx.gps.accuracy, Math.round(ctx.location.distance * 10) / 10, ctx.faceDistance, ch.score,
          qrVerified, evidencePath, ctx.suspicious.length > 0, JSON.stringify(ctx.suspicious), body.client_request_id || null, req.ip,
          (req.get('user-agent') || '').slice(0, 300), prevHash, hash])).rows[0];
      await c.query('UPDATE nsr_counters SET last_hash=$2 WHERE company_id=$1', [company.id, hash]);
      return { row, state };
    });
  } catch (e) {
    await deleteFile(evidencePath);
    if (e instanceof PunchBlocked) await fail(e);
    if (e.code === '23505') await fail(new PunchBlocked('DUPLICATE', 'Registro duplicado.'));
    throw e;
  }

  // 6) Notificações pós-registro
  const { row, state } = result;
  const sup = await supervisorsOf(company.id, ctx.employee.id);
  const ns = company.notification_settings || {};
  if (row.suspicious) {
    await notify({ companyId: company.id, userIds: sup, type: 'suspicious', severity: 'danger', title: 'Registro de ponto suspeito',
      message: `${ctx.employee.full_name} (${PUNCH_LABELS[row.type]}): ${ctx.suspicious.join('; ')}`, link: '/seguranca' });
  }
  if (row.type === 'entry' && state.expected.workday && !state.expected.flexible && ns.late !== false && state.dayPunches.length === 0) {
    const nowMin = Math.round((nowMs - localToUtc(state.workDate, 0, company.timezone).getTime()) / 60_000);
    const tol = schedule.tolerance_min ?? company.late_tolerance_min;
    if (nowMin - state.expected.start > tol) {
      await notify({ companyId: company.id, userIds: sup, type: 'late', severity: 'warning', title: 'Funcionário atrasado',
        message: `${ctx.employee.full_name} registrou entrada com ${nowMin - state.expected.start} min de atraso.`, link: '/presenca', dedupeKey: `late:${ctx.employee.id}:${state.workDate}` });
    }
  }
  return { punch: row, employee: ctx.employee, company };
}

function receipt(p, employee, company) {
  return {
    id: p.id, protocol: p.protocol, nsr: p.nsr, type: p.type, type_label: PUNCH_LABELS[p.type],
    punched_at: p.punched_at, local_date: zoned(p.punched_at, company.timezone).date, local_time: `${zoned(p.punched_at, company.timezone).time}:${zoned(p.punched_at, company.timezone).seconds}`,
    timezone: company.timezone, work_date: p.work_date, location: p.location_name, lat: p.lat, lng: p.lng, accuracy_m: p.accuracy_m, distance_m: p.distance_m,
    employee: { id: employee.id, name: employee.full_name, registration: employee.registration, cpf: employee.cpf ? `***.${employee.cpf.slice(3, 6)}.***-**` : null },
    company: { name: company.name, cnpj: company.cnpj }, hash: p.hash, source: p.source, suspicious: p.suspicious, has_evidence: !!p.evidence_path,
  };
}

// ---------------------------------------------------------------- rotas
r.get('/status', requireCompany, async (req, res) => {
  const empId = req.user.employee_id;
  if (!empId) throw bad('Usuário sem funcionário vinculado.');
  const company = await one('SELECT * FROM companies WHERE id=$1', [req.companyId]);
  const employee = await one(`SELECT e.*, d.name AS department, s.name AS schedule_name FROM employees e
     LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN schedules s ON s.id=e.schedule_id WHERE e.id=$1`, [empId]);
  const schedule = employee.schedule_id ? await one('SELECT * FROM schedules WHERE id=$1', [employee.schedule_id]) : null;
  const nowMs = Date.now();
  const client = { query: (t, p) => q(t, p) };
  const state = await sequenceState(client, company, employee, schedule, nowMs);
  const locations = await allowedLocations(company.id, employee);
  const today = await many(`SELECT p.id, p.type, p.punched_at, p.protocol, p.location_name FROM punches p WHERE p.employee_id=$1 AND p.work_date=$2
     AND NOT EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id) ORDER BY p.punched_at`, [empId, state.workDate]);
  const schedErr = schedule ? scheduleCheck(company, state, nowMs) : null;
  const fmt = (m) => (m === undefined || m === null ? null : `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  res.json({
    server_time: new Date(nowMs).toISOString(), timezone: company.timezone,
    employee: { id: employee.id, name: employee.full_name, registration: employee.registration, position: employee.position, department: employee.department,
      has_photo: !!employee.photo_path, face_enrolled: !!employee.face_enrolled_at, schedule: employee.schedule_name },
    consent: !!(await activeConsent(empId)),
    work_date: state.workDate,
    expected: { ...state.expected, start_hhmm: fmt(state.expected.start), end_hhmm: fmt(state.expected.end) },
    today: today.map((p) => ({ ...p, label: PUNCH_LABELS[p.type], time: zoned(p.punched_at, company.timezone).time })),
    allowed: state.allowed.map((t) => ({ type: t, label: PUNCH_LABELS[t] })),
    blocked: !schedule ? { code: 'NO_SCHEDULE', message: 'Você não possui escala de trabalho definida. Procure o RH.' }
      : schedErr ? { code: schedErr.code, message: schedErr.message }
        : !state.allowed.length ? { code: 'DAY_CLOSED', message: 'Sua jornada de hoje já foi encerrada.' } : null,
    locations: locations.map((l) => ({ id: l.id, name: l.name, lat: l.lat, lng: l.lng, radius_m: l.radius_m, require_qr: l.require_qr })),
    max_gps_accuracy_m: company.max_gps_accuracy_m,
  });
});

r.post('/', requireCompany, async (req, res) => {
  if (req.user.role === 'kiosk') throw forbidden('Use o modo terminal.');
  if (!req.user.employee_id) throw bad('Usuário sem funcionário vinculado.');
  const body = parse(punchBody, req.body);
  const employee = await one('SELECT * FROM employees WHERE id=$1 AND company_id=$2', [req.user.employee_id, req.companyId]);
  const { punch, company } = await performPunch(req, body, { employee });
  res.status(201).json(receipt(punch, employee, company));
});

/** Terminal compartilhado (quiosque): identificação automática do funcionário */
r.post('/kiosk', requireRole('kiosk'), requireCompany, async (req, res) => {
  const body = parse(punchBody, req.body);
  const loc = await one('SELECT * FROM locations WHERE id=$1 AND company_id=$2 AND active', [req.user.kiosk_location_id, req.companyId]);
  if (!loc) throw bad('Terminal sem local ativo vinculado.');
  const { punch, employee, company } = await performPunch(req, body, { kioskLocation: loc });
  res.status(201).json(receipt(punch, employee, company));
});

r.get('/kiosk/info', requireRole('kiosk'), requireCompany, async (req, res) => {
  const loc = await one('SELECT id, name, lat, lng, radius_m, require_qr FROM locations WHERE id=$1 AND company_id=$2', [req.user.kiosk_location_id, req.companyId]);
  const company = await one('SELECT name, timezone, max_gps_accuracy_m FROM companies WHERE id=$1', [req.companyId]);
  res.json({ location: loc, company, server_time: new Date().toISOString() });
});

async function loadPunchForUser(req) {
  const p = await one('SELECT * FROM punches WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!p) throw notFound();
  await assertEmployeeAccess(req, p.employee_id);
  return p;
}

r.get('/:id/receipt', requireCompany, async (req, res) => {
  const p = await loadPunchForUser(req);
  const [employee, company] = await Promise.all([one('SELECT * FROM employees WHERE id=$1', [p.employee_id]), one('SELECT * FROM companies WHERE id=$1', [p.company_id])]);
  const annul = await one('SELECT reason, created_at FROM punch_annulments WHERE punch_id=$1', [p.id]);
  res.json({ ...receipt(p, employee, company), annulled: annul });
});

r.get('/:id/receipt.pdf', requireCompany, async (req, res) => {
  const p = await loadPunchForUser(req);
  const [employee, company] = await Promise.all([one('SELECT * FROM employees WHERE id=$1', [p.employee_id]), one('SELECT * FROM companies WHERE id=$1', [p.company_id])]);
  const rc = receipt(p, employee, company);
  res.set('Content-Type', 'application/pdf').set('Content-Disposition', `inline; filename="comprovante-${rc.protocol}.pdf"`);
  const doc = new PDFDocument({ size: [300, 460], margin: 20 });
  doc.pipe(res);
  doc.fontSize(12).font('Helvetica-Bold').text('COMPROVANTE DE REGISTRO DE PONTO', { align: 'center' }).moveDown(0.5);
  doc.font('Helvetica').fontSize(9);
  const line = (k, v) => doc.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(String(v ?? '-'));
  line('Empresa', company.name); line('CNPJ', company.cnpj);
  doc.moveDown(0.4);
  line('Funcionário', employee.full_name); line('Matrícula', employee.registration); line('CPF', rc.employee.cpf);
  doc.moveDown(0.4);
  line('Tipo', rc.type_label); line('Data', rc.local_date.split('-').reverse().join('/')); line('Hora (servidor)', `${rc.local_time} (${company.timezone})`);
  line('Local', rc.location); line('Coordenadas', rc.lat ? `${rc.lat.toFixed(6)}, ${rc.lng.toFixed(6)}` : '-'); line('Distância do local', rc.distance_m !== null ? `${rc.distance_m} m` : '-');
  line('Origem', { facial: 'Reconhecimento facial', kiosk: 'Terminal (quiosque)', adjustment: 'Ajuste aprovado' }[p.source]);
  doc.moveDown(0.4);
  line('NSR', rc.nsr); line('Protocolo', rc.protocol);
  doc.moveDown(0.4).fontSize(7).font('Courier').text(`Hash SHA-256: ${rc.hash}`, { width: 260 });
  doc.end();
});

r.get('/:id/evidence', requireCompany, async (req, res) => {
  const p = await loadPunchForUser(req);
  if (req.user.role === 'manager') {
    const c = await one('SELECT manager_permissions FROM companies WHERE id=$1', [req.companyId]);
    if (!c.manager_permissions?.view_evidence) throw forbidden('Gestores não têm permissão para ver fotos de evidência.');
  }
  if (!p.evidence_path) throw notFound('Sem foto de evidência.');
  const buf = await readFile(p.evidence_path);
  if (!buf) throw new HttpError(410, 'Foto de evidência excluída pela política de retenção de dados.', 'EXPIRED');
  if (!isAdmin(req) && req.user.employee_id !== p.employee_id) await audit(req, { action: 'view_evidence', entity: 'punch', entityId: p.id });
  res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'private, no-store').send(buf);
});

/** Registros do próprio funcionário */
r.get('/mine/list', requireCompany, async (req, res) => {
  const from = String(req.query.from || addDays(new Date().toISOString().slice(0, 10), -30));
  const to = String(req.query.to || new Date().toISOString().slice(0, 10));
  res.json(await many(`SELECT p.id, p.type, p.punched_at, p.work_date, p.protocol, p.location_name, p.source,
      EXISTS (SELECT 1 FROM punch_annulments a WHERE a.punch_id=p.id) AS annulled
      FROM punches p WHERE p.employee_id=$1 AND p.work_date BETWEEN $2 AND $3 ORDER BY p.punched_at DESC`, [req.user.employee_id, from, to]));
});

export { PUNCH_TYPES, haversine, performPunch, PunchBlocked };
export default r;
