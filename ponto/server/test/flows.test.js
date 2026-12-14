// Testes de integração dos fluxos principais contra PostgreSQL real.
// Banco: TEST_DATABASE_URL (padrão postgres://ponto:ponto@localhost:5432/ponto_test) — é recriado a cada execução.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://ponto:ponto@localhost:5432/ponto_test';
process.env.ENFORCE_ADMIN_2FA = 'true';
process.env.DATA_DIR = path.join(os.tmpdir(), `ponto-test-${process.pid}`);

const { default: request } = await import('supertest');
const { pool, one, q } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { seed } = await import('../src/seed.js');
const { totpCode } = await import('../src/lib/crypto.js');

let app;
const MATRIZ = { lat: -23.564421, lng: -46.652492 };
const realNow = Date.now;
let clockOffset = 0;
const advance = (ms) => { clockOffset += ms; };

// ---------------------------------------------------------------- helpers
async function login(email, password = 'Senha@123') {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').set('X-Requested-With', 'ponto-web').send({ email, password });
  assert.equal(r.status, 200, `login ${email}: ${JSON.stringify(r.body)}`);
  return agent;
}
const H = { 'X-Requested-With': 'ponto-web' };
const post = (agent, url, body) => agent.post(url).set(H).send(body);
const put = (agent, url, body) => agent.put(url).set(H).send(body);

/** Vetor facial sintético determinístico de "uma pessoa" */
function person(seedN) {
  let s = seedN;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  return Array.from({ length: 128 }, () => rnd() * 0.18);
}
const jitter = (v, k) => v.map((x, i) => x + Math.sin(i * 7 + k) * 0.006);

/** Gera métricas por quadro que satisfazem as ações pedidas no desafio */
function traceFor(actions) {
  const fr = [];
  const push = (f) => fr.push({ t: fr.length * 140, ear: 0.3, yaw: 0.01 * (fr.length % 3), smile: 0.05, score: 0.95, ...f });
  push({}); push({});
  for (const a of actions) {
    if (a === 'blink') { push({ ear: 0.12 }); push({}); }
    if (a === 'turn_left') { push({ yaw: 0.32 }); push({ yaw: 0.05 }); }
    if (a === 'turn_right') { push({ yaw: -0.32 }); push({ yaw: -0.05 }); }
    if (a === 'smile') { push({ smile: 0.92 }); push({}); }
    push({});
  }
  push({}); push({}); push({});
  while (fr.length < 12) push({}); // duração mínima realista (> 1,2 s)
  return fr;
}
const PHOTO = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]).toString('base64')}`;

async function facePayload(agent, purpose, vec, { live = true, identical = false } = {}) {
  const ch = await post(agent, '/api/face/challenge', { purpose });
  assert.equal(ch.status, 200);
  const descriptors = [0, 1, 2, 3].map((k) => (identical ? vec : jitter(vec, k)));
  const trace = live ? traceFor(ch.body.actions) : Array.from({ length: 12 }, (_, i) => ({ t: i * 150, ear: 0.3, yaw: 0, smile: 0.05 }));
  return { challenge_id: ch.body.id, descriptors, trace, photo: PHOTO };
}
const gps = (lat, lng, accuracy = 12) => [0, 1, 2].map((i) => ({ lat: lat + i * 0.0000031, lng: lng - i * 0.0000027, accuracy: accuracy + i, timestamp: Date.now() }));

async function enroll(agent, vec, employeeId) {
  await post(agent, '/api/face/consent', { accept: true, employee_id: employeeId });
  const body = await facePayload(agent, 'enroll', vec);
  return post(agent, '/api/face/enroll', { ...body, employee_id: employeeId });
}
async function punch(agent, vec, extra = {}) {
  const body = await facePayload(agent, 'punch', vec, extra.face || {});
  delete extra.face;
  return post(agent, '/api/punch', { ...body, readings: gps(MATRIZ.lat, MATRIZ.lng), client_tz: 'America/Sao_Paulo', client_request_id: `r-${Math.random()}`, ...extra });
}

// ---------------------------------------------------------------- setup
let company; let bruno; let carla; let rh; let gestora; let flexId;
const BRUNO = person(11); const CARLA = person(29); const STRANGER = person(97);

before(async () => {
  Date.now = () => realNow() + clockOffset;
  await q('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  company = await seed({ demo: true, quiet: true });
  app = createApp();
  rh = await login('rh@horizonte.com.br');
  gestora = await login('gestora@horizonte.com.br');
  bruno = await login('funcionario@horizonte.com.br');
  carla = await login('carla@horizonte.com.br');
  // escala flexível 7 dias para tornar os testes de registro independentes do horário de execução
  const s = await post(rh, '/api/org/schedules', { name: 'Teste 24x7', type: 'flexible', config: { daily_minutes: 480, break_min: 60, days: [0, 1, 2, 3, 4, 5, 6], window_start: '00:00', window_end: '23:59' } });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  flexId = s.body.id;
  for (const reg of ['1002', '1003']) {
    const e = await one('SELECT id FROM employees WHERE registration=$1', [reg]);
    const r = await put(rh, `/api/employees/${e.id}`, { schedule_id: flexId });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => { Date.now = realNow; await pool.end(); });

// ---------------------------------------------------------------- autenticação / segurança
test('login: senha inválida retorna 401 e bloqueia após 5 tentativas', async () => {
  const a = request.agent(app);
  for (let i = 0; i < 5; i++) {
    const r = await post(a, '/api/auth/login', { email: 'isabela@horizonte.com.br', password: 'errada' });
    assert.equal(r.status, 401);
  }
  const r = await post(a, '/api/auth/login', { email: 'isabela@horizonte.com.br', password: 'Senha@123' });
  assert.equal(r.status, 423);
  assert.equal(r.body.code, 'LOCKED');
});

test('CSRF: requisição de escrita sem cabeçalho é bloqueada', async () => {
  const r = await request(app).post('/api/auth/login').send({ email: 'a@a.com', password: 'x' });
  assert.equal(r.status, 403);
});

test('2FA obrigatório para administrador geral (configuração e verificação TOTP)', async () => {
  const a = request.agent(app);
  let r = await post(a, '/api/auth/login', { email: 'admin@ponto.local', password: 'Admin@2026' });
  assert.equal(r.body.stage, 'mfa_setup');
  assert.equal((await a.get('/api/admin/companies')).status, 401, 'sem 2FA não acessa');
  const setup = await post(a, '/api/auth/mfa/setup', {});
  assert.ok(setup.body.secret);
  r = await post(a, '/api/auth/mfa/enable', { code: totpCode(setup.body.secret) });
  assert.equal(r.status, 200);
  assert.equal((await a.get('/api/admin/companies')).status, 200);
  const b = request.agent(app);
  r = await post(b, '/api/auth/login', { email: 'admin@ponto.local', password: 'Admin@2026' });
  assert.equal(r.body.stage, 'mfa');
  assert.equal((await post(b, '/api/auth/mfa/verify', { code: '000000' })).status, 401);
  r = await post(b, '/api/auth/mfa/verify', { code: totpCode(setup.body.secret) });
  assert.equal(r.status, 200);
  // multiempresa: cria empresa B e verifica isolamento
  const nb = await post(b, '/api/admin/companies', { name: 'Empresa B', cnpj: '11444777000161', admin_name: 'Admin B', admin_email: 'admin@b.com', admin_password: 'SenhaB123' });
  assert.equal(nb.status, 201, JSON.stringify(nb.body));
  await q('UPDATE companies SET require_admin_2fa=false WHERE id=$1', [nb.body.company.id]);
  const adminB = await login('admin@b.com', 'SenhaB123');
  const list = await adminB.get('/api/employees');
  assert.equal(list.body.length, 0, 'empresa B não vê funcionários da empresa A');
  const e = await one("SELECT id FROM employees WHERE registration='1002'");
  assert.equal((await adminB.get(`/api/employees/${e.id}`)).status, 403);
  assert.equal((await adminB.get(`/api/timesheet?employee_id=${e.id}&month=2026-12`)).status, 403);
});

// ---------------------------------------------------------------- biometria
test('cadastro facial exige consentimento LGPD e bloqueia rosto já cadastrado', async () => {
  const ch = await facePayload(bruno, 'enroll', BRUNO);
  const noConsent = await post(bruno, '/api/face/enroll', ch);
  assert.equal(noConsent.body.code, 'CONSENT_REQUIRED');
  const r = await enroll(bruno, BRUNO);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const tpl = await one("SELECT descriptor_enc FROM face_templates t JOIN employees e ON e.id=t.employee_id WHERE e.registration='1002' LIMIT 1");
  assert.ok(!tpl.descriptor_enc.includes('0.'), 'template armazenado criptografado');
  const dup = await enroll(carla, BRUNO);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'FACE_DUPLICATE');
  assert.equal((await enroll(carla, CARLA)).status, 201);
});

test('desafio de prova de vida é de uso único', async () => {
  const body = await facePayload(bruno, 'punch', BRUNO);
  const r1 = await post(bruno, '/api/punch', { ...body, readings: gps(0, 0) }); // fora da área: consome? não — GPS é validado antes
  assert.equal(r1.body.code, 'OUT_OF_AREA');
  const r2 = await post(bruno, '/api/punch', { ...body, readings: gps(MATRIZ.lat, MATRIZ.lng), client_request_id: 'x1' });
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  advance(120_000);
  const r3 = await post(bruno, '/api/punch', { ...body, readings: gps(MATRIZ.lat, MATRIZ.lng), client_request_id: 'x2' });
  assert.equal(r3.body.code, 'CHALLENGE_INVALID');
});

// ---------------------------------------------------------------- registro de ponto: bloqueios
test('registro fora da área autorizada é bloqueado e registrado', async () => {
  const body = await facePayload(bruno, 'punch', BRUNO);
  const r = await post(bruno, '/api/punch', { ...body, readings: gps(MATRIZ.lat + 0.0018, MATRIZ.lng) }); // ~200 m
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'OUT_OF_AREA');
  assert.equal(r.body.error, 'Registro não autorizado. Você está fora da área permitida para marcação de ponto.');
  assert.ok(r.body.distance_m > 150 && r.body.distance_m < 260);
  const att = await one("SELECT * FROM punch_attempts WHERE reason_code='OUT_OF_AREA' ORDER BY id DESC LIMIT 1");
  assert.ok(att.lat && att.distance_m > 150);
  const n = await one("SELECT count(*)::int AS n FROM notifications WHERE type='out_of_area'");
  assert.ok(n.n > 0, 'gestores notificados');
});

test('falha de GPS: indisponível e precisão insuficiente', async () => {
  let body = await facePayload(bruno, 'punch', BRUNO);
  let r = await post(bruno, '/api/punch', { ...body, readings: [], gps_error: 'Permissão de localização negada' });
  assert.equal(r.body.code, 'GPS_UNAVAILABLE');
  assert.match(r.body.error, /Permissão de localização negada/);
  body = await facePayload(bruno, 'punch', BRUNO);
  r = await post(bruno, '/api/punch', { ...body, readings: gps(MATRIZ.lat, MATRIZ.lng, 900) });
  assert.equal(r.body.code, 'GPS_LOW_ACCURACY');
});

test('reconhecimento facial inválido: rosto desconhecido, de outro funcionário e foto estática', async () => {
  let r = await punch(bruno, STRANGER);
  assert.equal(r.body.code, 'FACE_MISMATCH');
  r = await punch(bruno, CARLA);
  assert.equal(r.body.code, 'FACE_OTHER_EMPLOYEE');
  r = await punch(bruno, BRUNO, { face: { live: false } });
  assert.equal(r.body.code, 'LIVENESS_FAILED');
  r = await punch(bruno, BRUNO, { face: { identical: true } });
  assert.equal(r.body.code, 'LIVENESS_FAILED');
  const n = await one("SELECT count(*)::int AS n FROM punch_attempts WHERE reason_code IN ('FACE_MISMATCH','FACE_OTHER_EMPLOYEE','LIVENESS_FAILED')");
  assert.ok(n.n >= 4);
});

test('funcionário sem escala não pode registrar ponto', async () => {
  const joao = await login('joao@horizonte.com.br');
  const st = await joao.get('/api/punch/status');
  assert.equal(st.body.blocked.code, 'NO_SCHEDULE');
  const body = await facePayload(joao, 'punch', person(5));
  const r = await post(joao, '/api/punch', { ...body, readings: gps(MATRIZ.lat, MATRIZ.lng) });
  assert.equal(r.body.code, 'NO_SCHEDULE');
});

// ---------------------------------------------------------------- registro de ponto: sequência e duplicidade
test('sequência completa, duplicidade e jornada encerrada (horário do servidor)', async () => {
  // Bruno já tem "entrada" do teste de uso único; próximo esperado: intervalo ou saída
  let st = await bruno.get('/api/punch/status');
  assert.deepEqual(st.body.allowed.map((a) => a.type), ['break_out', 'exit']);
  let r = await punch(bruno, BRUNO, { type: 'break_in' });
  assert.equal(r.body.code, 'INVALID_SEQUENCE');
  advance(5 * 60_000);
  r = await punch(bruno, BRUNO, { type: 'break_out', client_request_id: 'dup-1' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.type, 'break_out');
  assert.match(r.body.protocol, /^\d{8}-\d{9}-[0-9A-F]{6}$/);
  const serverTime = new Date(r.body.punched_at).getTime();
  assert.ok(Math.abs(serverTime - Date.now()) < 5000, 'horário vem do servidor');
  // reenvio do mesmo pedido
  r = await punch(bruno, BRUNO, { client_request_id: 'dup-1' });
  assert.equal(r.body.code, 'DUPLICATE');
  // nova marcação em menos de 60 s
  r = await punch(bruno, BRUNO);
  assert.equal(r.body.code, 'DUPLICATE');
  advance(60 * 60_000);
  r = await punch(bruno, BRUNO); // tipo automático
  assert.equal(r.body.type, 'break_in');
  advance(4 * 3_600_000);
  r = await punch(bruno, BRUNO);
  assert.equal(r.body.type, 'exit');
  advance(10 * 60_000);
  r = await punch(bruno, BRUNO);
  assert.equal(r.body.code, 'DAY_CLOSED');
  st = await bruno.get('/api/punch/status');
  assert.equal(st.body.today.length, 4);
  // comprovante
  const rc = await bruno.get(`/api/punch/${st.body.today[0].id}/receipt.pdf`);
  assert.equal(rc.headers['content-type'], 'application/pdf');
});

test('funcionário não pode alterar seus registros nem acessar dados de outros', async () => {
  const p = await one("SELECT p.id FROM punches p JOIN employees e ON e.id=p.employee_id WHERE e.registration='1002' LIMIT 1");
  await assert.rejects(q('UPDATE punches SET punched_at=now() WHERE id=$1', [p.id]), /somente-inclusão/);
  await assert.rejects(q('DELETE FROM punches WHERE id=$1', [p.id]), /somente-inclusão/);
  assert.equal((await bruno.put(`/api/punch/${p.id}`).set(H).send({})).status, 404);
  const other = await one("SELECT id FROM employees WHERE registration='1003'");
  assert.equal((await bruno.get(`/api/timesheet?employee_id=${other.id}&month=2026-12`)).status, 403);
  assert.equal((await bruno.get('/api/dashboard')).status, 403);
  assert.equal((await post(bruno, '/api/employees', {})).status, 403);
});

// ---------------------------------------------------------------- ajustes e auditoria
test('ajuste de ponto: solicitação, aprovação pelo gestor, original preservado e auditado', async () => {
  const today = new Date(Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const day = new Date(Date.parse(`${today}T12:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
  const orig = await one("SELECT p.id FROM punches p JOIN employees e ON e.id=p.employee_id WHERE e.registration='1002' AND p.work_date=$1 ORDER BY punched_at LIMIT 1", [day]);
  const rq = await post(bruno, '/api/requests', { work_date: day, category: 'wrong_punch', reason: 'Registro de entrada feito com atraso por fila no elevador.',
    add_punches: [{ type: 'entry', time: '07:58' }], annul_punch_ids: orig ? [orig.id] : [] });
  assert.equal(rq.status, 201, JSON.stringify(rq.body));
  assert.equal((await post(bruno, `/api/requests/${rq.body.id}/review`, { decision: 'approve' })).status, 403, 'funcionário não aprova');
  const info = await post(gestora, `/api/requests/${rq.body.id}/review`, { decision: 'request_info', note: 'Envie o comprovante.' });
  assert.equal(info.body.status, 'info_requested');
  await post(bruno, `/api/requests/${rq.body.id}/message`, { message: 'Segue a justificativa.' });
  const ok = await post(gestora, `/api/requests/${rq.body.id}/review`, { decision: 'approve' });
  assert.equal(ok.body.status, 'approved', JSON.stringify(ok.body));
  const added = await one("SELECT * FROM punches WHERE adjustment_request_id=$1", [rq.body.id]);
  assert.equal(added.source, 'adjustment');
  if (orig) {
    assert.ok(await one('SELECT 1 FROM punches WHERE id=$1', [orig.id]), 'registro original preservado');
    assert.ok(await one('SELECT 1 FROM punch_annulments WHERE punch_id=$1', [orig.id]));
  }
  const audit = await rh.get('/api/audit?search=review_approve');
  assert.ok(audit.body.length >= 1);
  const integ = await rh.get('/api/security/integrity');
  assert.equal(integ.body.ok, true, JSON.stringify(integ.body.broken));
});

// ---------------------------------------------------------------- relatórios
test('espelho, banco de horas, assinatura e exportações', async () => {
  const month = new Date(Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  const t = await bruno.get(`/api/timesheet?month=${month}`);
  assert.equal(t.status, 200);
  assert.ok(t.body.days.length > 0 && 'balance_min' in t.body.hour_bank);
  assert.equal((await post(bruno, '/api/timesheet/sign', { month, password: 'errada' })).status, 400);
  const s = await post(bruno, '/api/timesheet/sign', { month, password: 'Senha@123' });
  assert.equal(s.status, 201);
  assert.match(s.body.data_hash, /^[0-9a-f]{64}$/);
  for (const [fmt, ct] of [['pdf', 'application/pdf'], ['xlsx', 'spreadsheetml'], ['csv', 'text/csv']]) {
    const r = await rh.get(`/api/reports/overtime?period=30d&format=${fmt}`);
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], new RegExp(ct));
  }
  for (const type of ['employee', 'presence', 'absences', 'lates', 'hour_bank', 'branch', 'out_of_area', 'suspicious', 'changes', 'productivity']) {
    const r = await rh.get(`/api/reports/${type}?period=30d`);
    assert.equal(r.status, 200, `${type}: ${JSON.stringify(r.body)}`);
  }
  const d = await gestora.get('/api/dashboard?period=7d');
  assert.equal(d.status, 200);
  assert.equal(d.body.live.total, 10, 'gestora vê a própria equipe (9 subordinados + ela)');
});

test('LGPD: exportação de dados e revogação elimina biometria', async () => {
  const data = await carla.get('/api/privacy/my-data');
  assert.equal(data.status, 200);
  assert.ok(data.body.employee && Array.isArray(data.body.punches));
  assert.equal((await post(carla, '/api/face/consent/revoke', {})).status, 200);
  const n = await one("SELECT count(*)::int AS n FROM face_templates t JOIN employees e ON e.id=t.employee_id WHERE e.registration='1003'");
  assert.equal(n.n, 0);
});

test('modo terminal (quiosque) identifica o funcionário pelo rosto', async () => {
  advance(14 * 3_600_000); // novo dia de trabalho
  const kiosk = await login('terminal@horizonte.com.br');
  const body = await facePayload(kiosk, 'punch', BRUNO);
  const r = await post(kiosk, '/api/punch/kiosk', { ...body, readings: gps(MATRIZ.lat, MATRIZ.lng), client_request_id: 'k1' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.employee.name, 'Bruno Henrique Souza');
  assert.equal(r.body.source, 'kiosk');
  const unknown = await facePayload(kiosk, 'punch', STRANGER);
  const r2 = await post(kiosk, '/api/punch/kiosk', { ...unknown, readings: gps(MATRIZ.lat, MATRIZ.lng) });
  assert.equal(r2.body.code, 'FACE_NOT_RECOGNIZED');
});

test('cadastros: escalas, locais, funcionários e empresa aceitam atualização parcial validada', async () => {
  advance(60_000);
  const rh = await login('rh@horizonte.com.br');
  const s = await one("SELECT id FROM schedules WHERE type='12x36' LIMIT 1");
  const bad = await put(rh, `/api/org/schedules/${s.id}`, { config: { start: '99:00' } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /12x36/);
  const ok = await put(rh, `/api/org/schedules/${s.id}`, { tolerance_min: 7 });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.tolerance_min, 7);
  const wrongType = await put(rh, `/api/org/schedules/${s.id}`, { type: 'weekly' });
  assert.equal(wrongType.status, 400);
  const d = await one("SELECT id FROM departments LIMIT 1");
  assert.equal((await put(rh, `/api/org/departments/${d.id}`, { name: 'Operações e Campo' })).status, 200);
  const loc = await one("SELECT id FROM locations LIMIT 1");
  assert.equal((await put(rh, `/api/locations/${loc.id}`, { radius_m: 120 })).status, 200);
  const emp = await one("SELECT id FROM employees WHERE registration='1004'");
  assert.equal((await put(rh, `/api/employees/${emp.id}`, { position: 'Analista' })).status, 200);
  assert.equal((await put(rh, '/api/admin/settings', { tolerance_min: 10 })).status, 200);
});

test('retenção LGPD elimina biometria de desligados após 30 dias e preserva a dos ativos', async () => {
  const { retention } = await import('../src/jobs/scheduler.js');
  const tpl = await one(`SELECT t.employee_id FROM face_templates t JOIN employees e ON e.id=t.employee_id WHERE e.active LIMIT 1`);
  assert.ok(tpl, 'deve haver template cadastrado pelos testes anteriores');
  const other = await one(`SELECT t.employee_id FROM face_templates t WHERE t.employee_id<>$1 LIMIT 1`, [tpl.employee_id]);
  await q(`UPDATE employees SET active=false, updated_at=now() - interval '31 days' WHERE id=$1`, [tpl.employee_id]);
  await retention();
  assert.equal((await one('SELECT count(*)::int AS n FROM face_templates WHERE employee_id=$1', [tpl.employee_id])).n, 0);
  if (other) assert.ok((await one('SELECT count(*)::int AS n FROM face_templates WHERE employee_id=$1', [other.employee_id])).n > 0);
  await q('UPDATE employees SET active=true WHERE id=$1', [tpl.employee_id]);
});

test('autocadastro pelo QR Code da empresa: cria funcionário com escala e local, e bloqueia QR inválido', async () => {
  const rh = await login('rh@horizonte.com.br');
  const sched = await one("SELECT id FROM schedules WHERE company_id=(SELECT company_id FROM users WHERE email='rh@horizonte.com.br') AND type='weekly' LIMIT 1");
  const loc = await one("SELECT id FROM locations WHERE name='Matriz - Paulista'");
  let inv = await put(rh, '/api/admin/invite?origin=https://ponto.exemplo.com', { schedule_id: sched.id, location_ids: [loc.id] });
  assert.equal(inv.status, 200, JSON.stringify(inv.body));
  assert.match(inv.body.url, /^https:\/\/ponto\.exemplo\.com\/cadastro\/[\w-]+$/);
  assert.match(inv.body.qr, /^data:image\/png;base64,/);
  const token = inv.body.url.split('/').pop();

  const anon = request.agent(app);
  const info = await anon.get(`/api/public/invite/${token}`);
  assert.equal(info.status, 200);
  assert.ok(info.body.company);
  // senha fraca e CPF inválido
  assert.equal((await post(anon, `/api/public/invite/${token}/signup`, { full_name: 'Maria Teste', cpf: '38491726519', email: 'maria@x.com', password: '123' })).body.code, 'WEAK_PASSWORD');
  assert.equal((await post(anon, `/api/public/invite/${token}/signup`, { full_name: 'Maria Teste', cpf: '11111111111', email: 'maria@x.com', password: 'Senha1234' })).status, 400);
  // sucesso: já entra logada
  const ok = await post(anon, `/api/public/invite/${token}/signup`, { full_name: 'Maria Teste', cpf: '384.917.265-19', email: 'Maria@X.com', password: 'Senha1234' });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.pending, []);
  const me = await anon.get('/api/auth/me');
  assert.equal(me.body.user.role, 'employee');
  const emp = await one("SELECT e.* FROM employees e WHERE cpf='38491726519'");
  assert.equal(emp.schedule_id, sched.id);
  assert.ok(await one('SELECT 1 FROM location_employees WHERE employee_id=$1 AND location_id=$2', [emp.id, loc.id]));
  assert.ok(await one("SELECT 1 FROM notifications WHERE type='self_signup'"));
  // mesmo CPF/e-mail de novo
  assert.equal((await post(request.agent(app), `/api/public/invite/${token}/signup`, { full_name: 'Outra', cpf: '38491726519', email: 'outra@x.com', password: 'Senha1234' })).body.code, 'CPF_TAKEN');
  assert.equal((await post(request.agent(app), `/api/public/invite/${token}/signup`, { full_name: 'Outra', cpf: '73015469800', email: 'maria@x.com', password: 'Senha1234' })).body.code, 'EMAIL_TAKEN');
  // gerar novo QR invalida o antigo; desativar bloqueia
  inv = await post(rh, '/api/admin/invite/rotate', {});
  assert.equal((await request(app).get(`/api/public/invite/${token}`)).status, 404);
  const token2 = inv.body.url.split('/').pop();
  await put(rh, '/api/admin/invite', { active: false });
  assert.equal((await request(app).get(`/api/public/invite/${token2}`)).body.code, 'INVITE_INVALID');
  // funcionário não acessa a configuração
  const maria = await login('maria@x.com', 'Senha1234');
  assert.equal((await maria.get('/api/admin/invite')).status, 403);
});

test('excluir funcionário: sem pontos é apagado; com pontos é recusado (deve ser desligado)', async () => {
  const rh = await login('rh@horizonte.com.br');
  const maria = await one("SELECT id FROM employees WHERE cpf='38491726519'");
  const comPontos = await one('SELECT employee_id AS id FROM punches LIMIT 1');
  const funcionario = await login('funcionario@horizonte.com.br');
  assert.equal((await funcionario.delete(`/api/employees/${maria.id}`).set(H)).status, 403);
  const recusa = await rh.delete(`/api/employees/${comPontos.id}`).set(H);
  assert.equal(recusa.status, 409);
  assert.equal(recusa.body.code, 'HAS_PUNCHES');
  assert.ok(await one('SELECT 1 FROM employees WHERE id=$1', [comPontos.id]));
  const ok = await rh.delete(`/api/employees/${maria.id}`).set(H);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(await one('SELECT 1 FROM employees WHERE id=$1', [maria.id]), null);
  assert.equal(await one("SELECT 1 FROM users WHERE email='maria@x.com'"), null);
  assert.ok(await one("SELECT 1 FROM audit_logs WHERE action='delete' AND entity='employee' AND entity_id=$1", [maria.id]));
});
