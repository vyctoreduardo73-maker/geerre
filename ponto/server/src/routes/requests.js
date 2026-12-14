// Solicitações de ajuste de ponto e documentos/atestados.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { requireCompany, employeeScope, assertEmployeeAccess, isAdmin, isManagerOrAdmin } from '../middleware/auth.js';
import { parse, bad, forbidden, notFound } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { notify, supervisorsOf } from '../lib/notify.js';
import { saveFile, readFile, sniffMime } from '../lib/storage.js';
import { localToUtc, hhmmToMin, zoned, addDays } from '../lib/time.js';
import { sha256 } from '../lib/crypto.js';
import { PUNCH_LABELS } from '../lib/journey.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: Number(process.env.MAX_UPLOAD_BYTES || 8_000_000) } });

export const CATEGORY_LABELS = {
  missing_entry: 'Esqueceu de registrar entrada', missing_exit: 'Esqueceu de registrar saída', missing_break: 'Esqueceu de registrar intervalo',
  gps: 'Problema com GPS', camera: 'Problema com câmera', face: 'Erro no reconhecimento facial', connection: 'Problema de conexão',
  wrong_punch: 'Registro incorreto', other: 'Outro motivo',
};

async function canReview(req, kind) {
  if (isAdmin(req)) return true;
  if (req.user.role !== 'manager') return false;
  const c = await one('SELECT manager_permissions FROM companies WHERE id=$1', [req.companyId]);
  return kind === 'doc' ? c.manager_permissions?.approve_documents !== false : c.manager_permissions?.approve_requests !== false;
}

// ================================================================ Ajustes
r.get('/', requireCompany, async (req, res) => {
  const scope = employeeScope(req, 'e', 2);
  const params = [req.companyId, ...scope.params];
  let where = `r.company_id=$1 AND ${scope.sql}`;
  if (req.query.status) { params.push(req.query.status); where += ` AND r.status=$${params.length}`; }
  if (req.query.mine === 'true') { params.push(req.user.employee_id); where += ` AND r.employee_id=$${params.length}`; }
  res.json(await many(
    `SELECT r.*, e.full_name, e.registration, u.name AS reviewer_name,
       (SELECT coalesce(json_agg(json_build_object('id',d.id,'title',d.title,'mime',d.mime)), '[]') FROM documents d WHERE d.request_id=r.id) AS attachments,
       (SELECT coalesce(json_agg(json_build_object('message',m.message,'at',m.created_at,'user',mu.name) ORDER BY m.created_at), '[]')
          FROM request_messages m LEFT JOIN users mu ON mu.id=m.user_id WHERE m.request_id=r.id) AS messages
       FROM adjustment_requests r JOIN employees e ON e.id=r.employee_id LEFT JOIN users u ON u.id=r.reviewer_user_id
      WHERE ${where} ORDER BY (r.status IN ('pending','info_requested')) DESC, r.created_at DESC LIMIT 500`, params));
});

const reqSchema = z.object({
  employee_id: z.string().uuid().optional(),
  work_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category: z.enum(Object.keys(CATEGORY_LABELS)),
  add_punches: z.array(z.object({ type: z.enum(['entry', 'break_out', 'break_in', 'exit']), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), next_day: z.boolean().optional() })).max(8).default([]),
  annul_punch_ids: z.array(z.string().uuid()).max(8).default([]),
  reason: z.string().min(10, 'Descreva o motivo com pelo menos 10 caracteres').max(2000),
});

r.post('/', requireCompany, async (req, res) => {
  const b = parse(reqSchema, req.body);
  const empId = b.employee_id || req.user.employee_id;
  if (!empId) throw bad('Usuário sem funcionário vinculado.');
  const emp = await assertEmployeeAccess(req, empId);
  const company = await one('SELECT * FROM companies WHERE id=$1', [req.companyId]);
  const today = zoned(Date.now(), company.timezone).date;
  if (b.work_date > today) throw bad('Não é possível solicitar ajuste para datas futuras.');
  if (b.work_date < addDays(today, -90)) throw bad('Prazo para solicitação de ajuste expirado (90 dias).');
  if (!b.add_punches.length && !b.annul_punch_ids.length && !['gps', 'camera', 'face', 'connection', 'other'].includes(b.category)) {
    throw bad('Informe os horários a incluir ou os registros a desconsiderar.');
  }
  for (const pid of b.annul_punch_ids) {
    if (!(await one('SELECT 1 FROM punches WHERE id=$1 AND employee_id=$2', [pid, emp.id]))) throw bad('Registro a desconsiderar inválido.');
  }
  const row = await one(`INSERT INTO adjustment_requests(company_id, employee_id, work_date, category, add_punches, annul_punch_ids, reason, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
  [req.companyId, emp.id, b.work_date, b.category, JSON.stringify(b.add_punches), JSON.stringify(b.annul_punch_ids), b.reason, req.user.id]);
  await audit(req, { action: 'create', entity: 'adjustment_request', entityId: row.id, after: row });
  if ((company.notification_settings || {}).pending_request !== false) {
    await notify({ companyId: req.companyId, userIds: await supervisorsOf(req.companyId, emp.id), type: 'pending_request', title: 'Nova solicitação de ajuste',
      message: `${emp.full_name}: ${CATEGORY_LABELS[b.category]} em ${b.work_date.split('-').reverse().join('/')}.`, link: '/solicitacoes' });
  }
  res.status(201).json(row);
});

r.post('/:id/message', requireCompany, async (req, res) => {
  const { message } = parse(z.object({ message: z.string().min(1).max(2000) }), req.body);
  const rq = await one('SELECT * FROM adjustment_requests WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!rq) throw notFound();
  const emp = await assertEmployeeAccess(req, rq.employee_id);
  await q('INSERT INTO request_messages(request_id, user_id, message) VALUES ($1,$2,$3)', [rq.id, req.user.id, message]);
  if (rq.status === 'info_requested' && req.user.employee_id === rq.employee_id) {
    await q("UPDATE adjustment_requests SET status='pending', updated_at=now() WHERE id=$1", [rq.id]);
    await notify({ companyId: req.companyId, userIds: await supervisorsOf(req.companyId, emp.id), type: 'pending_request', title: 'Solicitação respondida',
      message: `${emp.full_name} respondeu ao pedido de informações.`, link: '/solicitacoes' });
  }
  res.status(201).json({ ok: true });
});

r.post('/:id/cancel', requireCompany, async (req, res) => {
  const rq = await one('SELECT * FROM adjustment_requests WHERE id=$1 AND company_id=$2 AND employee_id=$3', [req.params.id, req.companyId, req.user.employee_id]);
  if (!rq) throw notFound();
  if (!['pending', 'info_requested'].includes(rq.status)) throw bad('Solicitação já analisada.');
  await q("UPDATE adjustment_requests SET status='cancelled', updated_at=now() WHERE id=$1", [rq.id]);
  await audit(req, { action: 'cancel', entity: 'adjustment_request', entityId: rq.id, before: rq });
  res.json({ ok: true });
});

/** Análise: aprovar / reprovar / solicitar informações. Aprovação gera registros novos (origem "ajuste") e anulações — os originais são preservados. */
r.post('/:id/review', requireCompany, async (req, res) => {
  const { decision, note } = parse(z.object({ decision: z.enum(['approve', 'reject', 'request_info']), note: z.string().max(2000).optional() }), req.body);
  if (!(await canReview(req, 'req'))) throw forbidden('Você não tem permissão para analisar solicitações.');
  const rq = await one('SELECT * FROM adjustment_requests WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!rq) throw notFound();
  const emp = await assertEmployeeAccess(req, rq.employee_id);
  if (req.user.employee_id && req.user.employee_id === rq.employee_id) throw forbidden('Você não pode analisar a própria solicitação.');
  if (!['pending', 'info_requested'].includes(rq.status)) throw bad('Solicitação já analisada.');
  if (decision !== 'approve' && !note) throw bad('Informe uma observação para o funcionário.');
  const company = await one('SELECT * FROM companies WHERE id=$1', [req.companyId]);
  const status = { approve: 'approved', reject: 'rejected', request_info: 'info_requested' }[decision];

  const after = await tx(async (c) => {
    if (decision === 'approve') {
      for (const pid of rq.annul_punch_ids) {
        await c.query(`INSERT INTO punch_annulments(punch_id, company_id, adjustment_request_id, reason, annulled_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [pid, req.companyId, rq.id, `Ajuste aprovado: ${rq.reason.slice(0, 200)}`, req.user.id]);
      }
      for (const ap of rq.add_punches) {
        const at = localToUtc(ap.next_day ? addDays(rq.work_date, 1) : rq.work_date, hhmmToMin(ap.time), company.timezone);
        const counter = (await c.query(`INSERT INTO nsr_counters(company_id, last_nsr) VALUES ($1,1) ON CONFLICT (company_id) DO UPDATE SET last_nsr=nsr_counters.last_nsr+1 RETURNING last_nsr, last_hash`, [req.companyId])).rows[0];
        const prev = counter.last_hash || '0'.repeat(64);
        const hash = sha256([prev, req.companyId, emp.id, counter.last_nsr, ap.type, at.toISOString(), 'adjustment', rq.id].join('|'));
        const protocol = `${rq.work_date.replace(/-/g, '')}-${String(counter.last_nsr).padStart(9, '0')}-AJ${hash.slice(0, 4).toUpperCase()}`;
        await c.query(`INSERT INTO punches(company_id, employee_id, nsr, protocol, type, punched_at, work_date, source, adjustment_request_id, location_name, prev_hash, hash, ip)
          VALUES ($1,$2,$3,$4,$5,$6,$7,'adjustment',$8,'Ajuste manual aprovado',$9,$10,$11)`,
        [req.companyId, emp.id, counter.last_nsr, protocol, ap.type, at, rq.work_date, rq.id, prev, hash, req.ip]);
        await c.query('UPDATE nsr_counters SET last_hash=$2 WHERE company_id=$1', [req.companyId, hash]);
      }
    }
    const row = (await c.query(`UPDATE adjustment_requests SET status=$2, review_note=$3, reviewer_user_id=$4, reviewed_at=now(), updated_at=now() WHERE id=$1 RETURNING *`,
      [rq.id, status, note || null, req.user.id])).rows[0];
    if (note) await c.query('INSERT INTO request_messages(request_id, user_id, message) VALUES ($1,$2,$3)', [rq.id, req.user.id, note]);
    await audit(req, { action: `review_${decision}`, entity: 'adjustment_request', entityId: rq.id, before: rq, after: row }, c);
    return row;
  });
  const empUser = await one('SELECT id FROM users WHERE employee_id=$1', [emp.id]);
  if (empUser) {
    await notify({ companyId: req.companyId, userIds: [empUser.id], type: 'request_reviewed', severity: decision === 'approve' ? 'success' : decision === 'reject' ? 'danger' : 'warning',
      title: { approve: 'Ajuste aprovado', reject: 'Ajuste reprovado', request_info: 'Mais informações solicitadas' }[decision],
      message: `Sua solicitação de ${rq.work_date.split('-').reverse().join('/')}${note ? `: ${note}` : '.'}`, link: '/solicitacoes' });
  }
  res.json(after);
});

// ================================================================ Documentos / atestados
r.get('/documents/list', requireCompany, async (req, res) => {
  const scope = employeeScope(req, 'e', 2);
  const params = [req.companyId, ...scope.params];
  let where = `d.company_id=$1 AND ${scope.sql}`;
  if (req.query.mine === 'true') { params.push(req.user.employee_id); where += ` AND d.employee_id=$${params.length}`; }
  if (req.query.status) { params.push(req.query.status); where += ` AND d.status=$${params.length}`; }
  res.json(await many(`SELECT d.id, d.employee_id, d.kind, d.title, d.description, d.original_name, d.mime, d.size_bytes, d.date_from, d.date_to, d.status,
      d.review_note, d.reviewed_at, d.created_at, d.request_id, e.full_name, u.name AS reviewer_name
      FROM documents d JOIN employees e ON e.id=d.employee_id LEFT JOIN users u ON u.id=d.reviewer_user_id
      WHERE ${where} ORDER BY d.created_at DESC LIMIT 500`, params));
});

r.post('/documents', requireCompany, upload.single('file'), async (req, res) => {
  const b = parse(z.object({
    employee_id: z.string().uuid().optional(), kind: z.enum(['medical', 'justification', 'adjustment', 'other']), title: z.string().min(2).max(160),
    description: z.string().max(2000).optional(), date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
    date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')), request_id: z.string().uuid().optional().or(z.literal('')),
  }), req.body);
  if (!req.file) throw bad('Anexe o arquivo (PDF, JPG ou PNG).');
  const mime = sniffMime(req.file.buffer);
  if (!mime) throw bad('Formato não permitido. Envie PDF, JPG, PNG ou WEBP.');
  const emp = await assertEmployeeAccess(req, b.employee_id || req.user.employee_id);
  if (b.date_from && b.date_to && b.date_to < b.date_from) throw bad('Período inválido.');
  if (b.request_id && !(await one('SELECT 1 FROM adjustment_requests WHERE id=$1 AND employee_id=$2', [b.request_id, emp.id]))) throw bad('Solicitação inválida.');
  const path = await saveFile(req.companyId, 'documents', req.file.buffer, mime.split('/')[1]);
  const row = await one(`INSERT INTO documents(company_id, employee_id, kind, title, description, file_path, original_name, mime, size_bytes, date_from, date_to, request_id, uploaded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id, kind, title, status, date_from, date_to, created_at`,
  [req.companyId, emp.id, b.kind, b.title, b.description || null, path, req.file.originalname.slice(0, 200), mime, req.file.size, b.date_from || null, b.date_to || b.date_from || null, b.request_id || null, req.user.id]);
  await audit(req, { action: 'upload', entity: 'document', entityId: row.id, after: row });
  await notify({ companyId: req.companyId, userIds: await supervisorsOf(req.companyId, emp.id), type: 'pending_request', title: 'Novo documento enviado',
    message: `${emp.full_name} enviou: ${b.title}.`, link: '/documentos' });
  res.status(201).json(row);
});

r.get('/documents/:id/file', requireCompany, async (req, res) => {
  const d = await one('SELECT * FROM documents WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!d) throw notFound();
  await assertEmployeeAccess(req, d.employee_id);
  const buf = await readFile(d.file_path);
  if (!buf) throw notFound('Arquivo removido.');
  res.set('Content-Type', d.mime).set('Content-Disposition', `inline; filename="${encodeURIComponent(d.original_name || 'documento')}"`).set('Cache-Control', 'private, no-store').send(buf);
});

r.post('/documents/:id/review', requireCompany, async (req, res) => {
  const { decision, note } = parse(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().max(1000).optional() }), req.body);
  if (!isManagerOrAdmin(req) || !(await canReview(req, 'doc'))) throw forbidden();
  const d = await one('SELECT * FROM documents WHERE id=$1 AND company_id=$2', [req.params.id, req.companyId]);
  if (!d) throw notFound();
  await assertEmployeeAccess(req, d.employee_id);
  if (req.user.employee_id === d.employee_id) throw forbidden('Você não pode analisar o próprio documento.');
  const after = await one(`UPDATE documents SET status=$2, review_note=$3, reviewer_user_id=$4, reviewed_at=now() WHERE id=$1 RETURNING id, status, review_note, reviewed_at`,
    [d.id, decision === 'approve' ? 'approved' : 'rejected', note || null, req.user.id]);
  await audit(req, { action: `document_${decision}`, entity: 'document', entityId: d.id, before: { status: d.status }, after });
  const u = await one('SELECT id FROM users WHERE employee_id=$1', [d.employee_id]);
  if (u) await notify({ companyId: req.companyId, userIds: [u.id], type: 'document_reviewed', severity: decision === 'approve' ? 'success' : 'danger',
    title: decision === 'approve' ? 'Documento aprovado' : 'Documento reprovado', message: `${d.title}${note ? `: ${note}` : ''}`, link: '/documentos' });
  res.json(after);
});

export { PUNCH_LABELS };
export default r;
