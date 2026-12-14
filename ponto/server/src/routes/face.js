import { Router } from 'express';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { config } from '../config.js';
import { requireCompany, assertEmployeeAccess, isAdmin } from '../middleware/auth.js';
import { parse, bad, forbidden, notFound, HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import {
  pickActions, ACTION_LABELS, verifyLiveness, checkDescriptorSet, mean, encryptDescriptor, decryptDescriptor, identify, distance, isDescriptor,
} from '../lib/face.js';
import { saveFile, decodeImageDataUrl, deleteFile } from '../lib/storage.js';

const r = Router();

export const CONSENT_TERM = `TERMO DE CONSENTIMENTO PARA TRATAMENTO DE DADOS BIOMÉTRICOS (versão ${config.consentTermVersion})

Em conformidade com a Lei nº 13.709/2018 (LGPD), art. 11, declaro estar ciente e de acordo que:
1. FINALIDADE: meus dados biométricos faciais serão utilizados exclusivamente para confirmar minha identidade no registro de ponto eletrônico e prevenir fraudes.
2. DADOS TRATADOS: um modelo matemático (vetor numérico) derivado da imagem do meu rosto e fotos de evidência capturadas no momento de cada registro. O modelo não permite reconstruir a imagem original.
3. SEGURANÇA: os dados são armazenados criptografados (AES-256), com acesso restrito a pessoas autorizadas, e não são compartilhados com terceiros nem usados para outras finalidades.
4. RETENÇÃO: o modelo biométrico é mantido enquanto durar o vínculo ou até a revogação deste consentimento. Fotos de evidência são excluídas automaticamente conforme a política de retenção da empresa.
5. DIREITOS: posso, a qualquer momento, solicitar acesso, correção, portabilidade ou eliminação dos meus dados biométricos e revogar este consentimento. Na revogação, o registro de ponto deverá ser feito por meio alternativo definido pela empresa, sem prejuízo ao meu vínculo.
6. CONTROLADOR: a empresa empregadora é a controladora dos dados; o encarregado (DPO) pode ser contatado pelos canais informados pela empresa.`;

r.get('/consent/term', (_req, res) => res.json({ version: config.consentTermVersion, text: CONSENT_TERM }));

async function targetEmployee(req, employeeId) {
  const id = employeeId || req.user.employee_id;
  if (!id) throw bad('Usuário sem funcionário vinculado.');
  if (id !== req.user.employee_id && !isAdmin(req)) throw forbidden('Somente administradores podem gerenciar a biometria de outros funcionários.');
  return assertEmployeeAccess(req, id);
}

export async function activeConsent(employeeId) {
  return one('SELECT * FROM biometric_consents WHERE employee_id=$1 AND revoked_at IS NULL ORDER BY accepted_at DESC LIMIT 1', [employeeId]);
}

r.get('/status{/:employeeId}', requireCompany, async (req, res) => {
  const emp = await targetEmployee(req, req.params.employeeId);
  const consent = await activeConsent(emp.id);
  const t = await one('SELECT count(*)::int AS n, max(created_at) AS at FROM face_templates WHERE employee_id=$1 AND active', [emp.id]);
  res.json({ employee_id: emp.id, consent, enrolled: t.n > 0, enrolled_at: t.at });
});

r.post('/consent', requireCompany, async (req, res) => {
  const { employee_id, accept } = parse(z.object({ employee_id: z.string().uuid().optional(), accept: z.literal(true) }), req.body);
  const emp = await targetEmployee(req, employee_id);
  if (await activeConsent(emp.id)) return res.json({ ok: true, already: true });
  const c = await one(`INSERT INTO biometric_consents(company_id, employee_id, term_version, accepted_by_user_id, ip, user_agent)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [req.companyId, emp.id, config.consentTermVersion, req.user.id, req.ip, (req.get('user-agent') || '').slice(0, 300)]);
  await audit(req, { action: 'biometric_consent', entity: 'employee', entityId: emp.id, after: { accept, term: config.consentTermVersion, by: req.user.id } });
  res.status(201).json(c);
});

/** Revoga consentimento e ELIMINA os dados biométricos (LGPD art. 18) */
r.post('/consent/revoke', requireCompany, async (req, res) => {
  const { employee_id } = parse(z.object({ employee_id: z.string().uuid().optional() }), req.body);
  const emp = await targetEmployee(req, employee_id);
  await tx(async (c) => {
    await c.query('UPDATE biometric_consents SET revoked_at=now() WHERE employee_id=$1 AND revoked_at IS NULL', [emp.id]);
    await c.query('DELETE FROM face_templates WHERE employee_id=$1', [emp.id]);
    await c.query('UPDATE employees SET face_enrolled_at=NULL, photo_path=NULL WHERE id=$1', [emp.id]);
    await audit(req, { action: 'biometric_deleted', entity: 'employee', entityId: emp.id }, c);
  });
  await deleteFile(emp.photo_path);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- desafio de prova de vida
r.post('/challenge', async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Não autenticado.', 'UNAUTHENTICATED');
  const { purpose } = parse(z.object({ purpose: z.enum(['enroll', 'punch']) }), req.body);
  const actions = pickActions(purpose === 'enroll' ? 3 : 1); // ponto do dia a dia: 1 movimento
  const ch = await one(`INSERT INTO challenges(user_id, purpose, actions, expires_at) VALUES ($1,$2,$3, now() + interval '3 minutes') RETURNING id, actions, expires_at`,
    [req.user.id, purpose, JSON.stringify(actions)]);
  res.json({ ...ch, labels: actions.map((a) => ACTION_LABELS[a]), server_time: new Date().toISOString() });
});

/** Consome um desafio (uso único) e valida prova de vida + coerência dos descritores */
export async function consumeChallenge(userId, purpose, body) {
  const ch = await one(
    `UPDATE challenges SET used_at=now() WHERE id=$1 AND user_id=$2 AND purpose=$3 AND used_at IS NULL RETURNING *, (expires_at > now()) AS valid`,
    [body.challenge_id, userId, purpose]);
  if (!ch) return { ok: false, code: 'CHALLENGE_INVALID', message: 'Desafio de prova de vida inválido ou já utilizado. Tente novamente.' };
  if (!ch.valid) return { ok: false, code: 'CHALLENGE_EXPIRED', message: 'Tempo para prova de vida esgotado. Tente novamente.' };
  const live = verifyLiveness(ch.actions, body.trace);
  const set = checkDescriptorSet(body.descriptors);
  if (!live.ok || !set.ok) {
    return { ok: false, code: 'LIVENESS_FAILED', message: 'Prova de vida não confirmada. Siga as instruções na tela, com o rosto bem iluminado.', reasons: [...live.reasons, ...set.reasons], score: live.score };
  }
  return { ok: true, probe: mean(body.descriptors), score: live.score, spread: set.spread };
}

export async function companyTemplates(companyId) {
  const rows = await many(
    `SELECT t.employee_id, t.descriptor_enc FROM face_templates t JOIN employees e ON e.id=t.employee_id
      WHERE t.company_id=$1 AND t.active AND e.active`, [companyId]);
  return rows.map((t) => ({ employee_id: t.employee_id, descriptor: decryptDescriptor(t.descriptor_enc) }));
}

export const faceBody = z.object({
  challenge_id: z.string().uuid(),
  descriptors: z.array(z.array(z.number())).min(3).max(12),
  trace: z.array(z.object({ t: z.number(), ear: z.number(), yaw: z.number(), smile: z.number(), score: z.number().optional() })).min(1).max(600),
  photo: z.string().max(900_000),
});

r.post('/enroll', requireCompany, async (req, res) => {
  const body = parse(faceBody.extend({ employee_id: z.string().uuid().optional() }), req.body);
  const emp = await targetEmployee(req, body.employee_id);
  if (!emp.active) throw bad('Funcionário inativo.');
  if (!(await activeConsent(emp.id))) throw bad('É necessário aceitar o termo de consentimento biométrico antes do cadastro facial.', 'CONSENT_REQUIRED');
  const company = await one('SELECT face_threshold FROM companies WHERE id=$1', [req.companyId]);
  const threshold = Number(company.face_threshold);
  const photo = decodeImageDataUrl(body.photo);
  if (!photo) throw bad('Foto inválida.');
  if (!body.descriptors.every(isDescriptor)) throw bad('Descritores faciais inválidos.');

  const ch = await consumeChallenge(req.user.id, 'enroll', body);
  if (!ch.ok) throw new HttpError(422, ch.message, ch.code, { reasons: ch.reasons });

  const templates = await companyTemplates(req.companyId);
  const own = templates.filter((t) => t.employee_id === emp.id);
  // atualização feita pelo próprio funcionário exige que o rosto corresponda ao cadastro atual
  if (own.length && !isAdmin(req)) {
    const dMin = Math.min(...own.map((t) => distance(ch.probe, t.descriptor)));
    if (dMin > threshold + 0.08) throw forbidden('O rosto não corresponde ao cadastro atual. A atualização deve ser feita por um administrador.');
  }
  // impede cadastrar o rosto de outra pessoa já cadastrada
  const others = identify(ch.probe, templates.filter((t) => t.employee_id !== emp.id));
  if (others.best && others.best.distance < threshold) {
    await audit(req, { action: 'enroll_duplicate_face_blocked', entity: 'employee', entityId: emp.id, after: { matched_employee: others.best.employee_id, distance: others.best.distance } });
    throw new HttpError(409, 'Este rosto já está cadastrado para outro funcionário. Cadastro bloqueado.', 'FACE_DUPLICATE');
  }
  const photoPath = await saveFile(req.companyId, 'photos', photo.buffer, photo.ext);
  await tx(async (c) => {
    await c.query('UPDATE face_templates SET active=false WHERE employee_id=$1', [emp.id]);
    await c.query('INSERT INTO face_templates(company_id, employee_id, descriptor_enc, quality) VALUES ($1,$2,$3,$4)',
      [req.companyId, emp.id, encryptDescriptor(ch.probe), 1 - ch.spread]);
    // guarda também quadros individuais para robustez a variações de pose/luz
    for (const d of body.descriptors.slice(0, 4)) {
      await c.query('INSERT INTO face_templates(company_id, employee_id, descriptor_enc, quality) VALUES ($1,$2,$3,$4)', [req.companyId, emp.id, encryptDescriptor(d), null]);
    }
    await c.query('DELETE FROM face_templates WHERE employee_id=$1 AND NOT active', [emp.id]);
    await c.query('UPDATE employees SET face_enrolled_at=now(), photo_path=$2, updated_at=now() WHERE id=$1', [emp.id, photoPath]);
    await audit(req, { action: own.length ? 'face_updated' : 'face_enrolled', entity: 'employee', entityId: emp.id, after: { liveness: ch.score } }, c);
  });
  await deleteFile(emp.photo_path);
  res.status(201).json({ ok: true, updated: own.length > 0 });
});

r.delete('/template/:employeeId', requireCompany, async (req, res) => {
  if (!isAdmin(req)) throw forbidden();
  const emp = await assertEmployeeAccess(req, req.params.employeeId);
  if (!emp) throw notFound();
  await q('DELETE FROM face_templates WHERE employee_id=$1', [emp.id]);
  await q('UPDATE employees SET face_enrolled_at=NULL WHERE id=$1', [emp.id]);
  await audit(req, { action: 'face_template_deleted', entity: 'employee', entityId: emp.id });
  res.json({ ok: true });
});

export default r;
