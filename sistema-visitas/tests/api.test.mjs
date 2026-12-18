// Teste ponta a ponta da API. Requer o servidor rodando e o banco com o seed.
// Uso: BASE_URL=http://localhost:3000 node tests/api.test.mjs
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✔', msg); } else { fail++; console.log('  ✘', msg); } };

function session() {
  let cookie = '';
  const call = async (method, path, body, form) => {
    const res = await fetch(BASE + path, {
      method, redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: form ?? (body ? JSON.stringify(body) : undefined),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json() : await res.arrayBuffer() };
  };
  return {
    get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p),
    upload: (p, form) => call('POST', p, null, form),
    login: async (email, password) => (await call('POST', '/api/auth/login', { email, password })).status === 200,
  };
}

const iso = (d) => d.toISOString();
const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const admin = session(), manager = session(), carlos = session(), ana = session(), anon = session();
  console.log('\n# Autenticação');
  ok(!(await admin.login('admin@empresa.com', 'senha-errada')), 'senha errada é rejeitada');
  ok(await admin.login('admin@empresa.com', 'Admin@123'), 'admin faz login');
  ok(await manager.login('gerente@empresa.com', 'Gerente@123'), 'gerente faz login');
  const stamp = Date.now();
  const mkEmp = (n) => admin.post('/api/users', { name: `${n} Teste ${stamp}`, email: `${n.toLowerCase()}${stamp}@teste.com`, role: 'EMPLOYEE', password: 'Func@1234', position: 'Técnico' });
  const cU = await mkEmp('Carlos'), aU = await mkEmp('Ana');
  ok(cU.status === 200 && aU.status === 200, 'cria funcionários de teste');
  ok(await carlos.login(cU.data.email, 'Func@1234'), 'funcionário faz login');
  ok(await ana.login(aU.data.email, 'Func@1234'), 'segunda funcionária faz login');
  ok((await anon.get('/api/appointments')).status === 401, 'API sem sessão retorna 401');
  const me = (await carlos.get('/api/auth/me')).data;
  ok(me.user.role === 'EMPLOYEE' && me.user.employeeId, 'sessão do funcionário traz perfil de funcionário');

  console.log('\n# Clientes e validação');
  ok((await admin.post('/api/clients', { name: 'X', document: '123' })).status === 400, 'rejeita nome curto e CPF inválido');
  const badEmail = await admin.post('/api/clients', { name: 'Teste', email: 'nao-e-email' });
  ok(badEmail.status === 400 && badEmail.data.fields?.email, 'rejeita e-mail inválido com mensagem no campo');
  const cl = await admin.post('/api/clients', { name: 'Cliente Teste Automatizado', document: '529.982.247-25', phone: '(94) 99999-0000', zipCode: '68515-000', state: 'pa', city: 'Parauapebas', street: 'Rua Teste', number: '1' });
  ok(cl.status === 200 && cl.data.document === '52998224725' && cl.data.state === 'PA', 'cria cliente e normaliza CPF/UF');
  const clientId = cl.data.id;
  ok((await admin.get('/api/clients?q=529982')).data.items.some((c) => c.id === clientId), 'pesquisa por documento');
  ok((await admin.get('/api/clients?q=99999-0000')).data.items.some((c) => c.id === clientId), 'pesquisa por telefone');
  ok((await admin.put(`/api/clients/${clientId}`, { name: 'Cliente Teste Editado', document: '52998224725' })).data.name === 'Cliente Teste Editado', 'edita cliente');
  ok((await carlos.get('/api/clients')).status === 403, 'funcionário não lista clientes');

  console.log('\n# Agendamento e conflitos');
  const emps = (await admin.get('/api/employees')).data;
  const carlosEmp = emps.find((e) => e.id === cU.data.employee.id);
  const anaEmp = emps.find((e) => e.id === aU.data.employee.id);
  const base = { clientId, employeeId: carlosEmp.id, type: 'Visita técnica', address: 'Rua Teste, 1 - Parauapebas/PA', subject: 'Teste automatizado', priority: 'HIGH' };
  const s1 = at(3, 6), e1 = at(3, 7);
  const a1 = await manager.post('/api/appointments', { ...base, startAt: iso(s1), endAt: iso(e1) });
  ok(a1.status === 200, 'gerente agenda visita');
  const conflict = await admin.post('/api/appointments', { ...base, startAt: iso(at(3, 6, 30)), endAt: iso(at(3, 7, 30)) });
  ok(conflict.status === 409 && /Conflito/.test(conflict.data.error), 'impede conflito para o mesmo funcionário');
  ok((await admin.post('/api/appointments', { ...base, employeeId: anaEmp.id, startAt: iso(at(3, 6, 30)), endAt: iso(at(3, 7, 30)) })).status === 200, 'permite mesmo horário para outro funcionário');
  ok((await admin.post('/api/appointments', { ...base, startAt: iso(e1), endAt: iso(s1) })).status === 400, 'rejeita término antes do início');
  ok((await carlos.post('/api/appointments', { ...base, startAt: iso(at(4, 6)), endAt: iso(at(4, 7)) })).status === 403, 'funcionário não cria agendamento');
  const av = await admin.get(`/api/availability?dayStart=${iso(at(3, 0))}&dayEnd=${iso(at(4, 0))}&start=${iso(at(3, 6, 15))}&end=${iso(at(3, 6, 45))}`);
  ok(av.data.find((e) => e.id === carlosEmp.id)?.free === false, 'disponibilidade mostra funcionário ocupado');
  const id = a1.data.id;

  console.log('\n# Permissões do funcionário');
  const own = (await carlos.get('/api/appointments')).data;
  ok(own.length > 0 && own.every((a) => a.employee.id === carlosEmp.id), 'funcionário vê somente as próprias visitas');
  const anaVisit = (await ana.get('/api/appointments')).data[0];
  ok(!!anaVisit, 'segunda funcionária tem visita');
  ok((await carlos.get(`/api/appointments/${anaVisit.id}`)).status === 404, 'funcionário não acessa visita de outro');
  ok((await carlos.get('/api/dashboard?from=x')).status === 403, 'funcionário não acessa o painel');
  ok((await carlos.get('/api/reports')).status === 403, 'funcionário não acessa relatórios');
  ok((await carlos.get('/api/users')).status === 403 && (await manager.get('/api/users')).status === 403, 'apenas admin gerencia usuários');
  ok((await manager.get('/api/settings')).status === 403, 'gerente não altera configurações');
  ok((await carlos.get(`/api/clients/${clientId}`)).status === 200, 'funcionário consulta cliente da sua visita');
  ok((await carlos.post(`/api/appointments/${id}/action`, { action: 'cancel', reason: 'teste' })).status === 403, 'funcionário não cancela');
  ok((await carlos.put(`/api/appointments/${id}`, { ...base, startAt: iso(s1), endAt: iso(e1) })).status === 403, 'funcionário não edita agendamento');

  console.log('\n# Notificações');
  const nCarlos = (await carlos.get('/api/notifications')).data;
  ok(nCarlos.items.some((n) => n.type === 'NEW' && n.appointmentId === id), 'funcionário recebe aviso de nova visita');

  console.log('\n# Execução da visita');
  ok((await carlos.post(`/api/appointments/${id}/action`, { action: 'finish', report: 'x', result: 'SUCCESS' })).status === 400, 'não finaliza visita não iniciada');
  ok((await carlos.post(`/api/appointments/${id}/action`, { action: 'confirm' })).status === 200, 'confirma presença');
  ok((await carlos.post(`/api/appointments/${id}/action`, { action: 'depart' })).status === 200, 'registra deslocamento');
  ok((await carlos.post(`/api/appointments/${id}/action`, { action: 'start', geo: { latitude: -6.0679, longitude: -49.9022, accuracy: 12 } })).status === 200, 'inicia visita com GPS');
  const form = new FormData();
  form.append('files', new Blob([PNG], { type: 'image/png' }), 'foto.png');
  const up = await carlos.upload(`/api/appointments/${id}/attachments`, form);
  ok(up.status === 200 && up.data[0].stage === 'EXECUTION', 'anexa foto durante a execução');
  const bad = new FormData(); bad.append('files', new Blob(['MZ'], { type: 'application/x-msdownload' }), 'virus.exe');
  ok((await carlos.upload(`/api/appointments/${id}/attachments`, bad)).status === 400, 'bloqueia tipo de arquivo não permitido');
  ok((await carlos.post(`/api/appointments/${id}/action`, { action: 'note', text: 'Portão fechado, aguardei 5 min' })).status === 200, 'registra ocorrência');
  ok((await carlos.post(`/api/appointments/${id}/action`, { action: 'finish', report: 'Equipamento revisado.', observations: 'Ok', result: 'SUCCESS', needsReturn: true, returnNotes: 'Trocar peça' })).status === 200, 'finaliza visita com relatório');
  const done = (await admin.get(`/api/appointments/${id}`)).data;
  ok(done.status === 'COMPLETED' && done.execution.startLatitude === -6.0679 && done.execution.needsReturn && done.execution.finishedAt, 'execução registrada (GPS, conclusão, retorno)');
  const actions = done.history.map((h) => h.action);
  ok(['Agendamento criado', 'Presença confirmada', 'Deslocamento iniciado', 'Visita iniciada', 'Anexos adicionados', 'Ocorrência registrada', 'Visita finalizada'].every((x) => actions.includes(x)), 'histórico completo gravado');
  const img = await carlos.get(`/api/attachments/${up.data[0].id}`);
  ok(img.status === 200 && Buffer.from(img.data).equals(PNG), 'baixa o anexo íntegro');
  ok((await carlos.del(`/api/attachments/${up.data[0].id}`)).status === 403, 'funcionário não remove anexo de visita concluída');
  ok((await admin.del(`/api/appointments/${id}`)).status === 403, 'nem o admin exclui visita concluída');
  ok((await admin.put(`/api/appointments/${id}`, { ...base, startAt: iso(s1), endAt: iso(e1) })).status === 400, 'visita concluída não pode ser editada');
  ok((await manager.get('/api/notifications')).data.items.some((n) => n.type === 'COMPLETED' && n.appointmentId === id), 'gestor é notificado da conclusão');

  console.log('\n# Reagendar, cancelar, duplicar');
  const a2 = (await admin.post('/api/appointments', { ...base, startAt: iso(at(5, 6)), endAt: iso(at(5, 7)) })).data;
  ok((await carlos.post(`/api/appointments/${a2.id}/action`, { action: 'request_reschedule', reason: 'Cliente pediu outro dia', suggestion: 'sexta' })).status === 200, 'funcionário solicita reagendamento');
  ok((await manager.get('/api/notifications')).data.items.some((n) => n.type === 'RESCHEDULE_REQUEST'), 'gestor recebe solicitação de reagendamento');
  ok((await admin.get('/api/appointments?rescheduleRequested=1')).data.some((a) => a.id === a2.id), 'solicitação aparece na lista');
  const occupied = (await admin.post('/api/appointments', { ...base, startAt: iso(at(6, 6)), endAt: iso(at(6, 7)) })).data;
  ok((await manager.post(`/api/appointments/${a2.id}/action`, { action: 'reschedule', startAt: iso(at(6, 6, 30)), endAt: iso(at(6, 7, 30)) })).status === 409, 'reagendamento também verifica conflito');
  ok((await manager.post(`/api/appointments/${a2.id}/action`, { action: 'reschedule', startAt: iso(at(6, 5)), endAt: iso(at(6, 5, 45)), reason: 'pedido do cliente' })).status === 200, 'gerente reagenda');
  const a2r = (await admin.get(`/api/appointments/${a2.id}`)).data;
  ok(a2r.status === 'RESCHEDULED' && a2r.rescheduleRequestedAt === null && a2r.history.some((h) => h.action === 'Visita reagendada'), 'status Reagendada e histórico registrado');
  const dup = await manager.post(`/api/appointments/${a2.id}/action`, { action: 'duplicate', startAt: iso(at(8, 6)), endAt: iso(at(8, 7)) });
  ok(dup.status === 200 && dup.data.id, 'duplica agendamento');
  ok((await manager.post(`/api/appointments/${occupied.id}/action`, { action: 'cancel', reason: 'Cliente desistiu' })).data.ok, 'cancela visita');
  ok((await admin.get(`/api/appointments/${occupied.id}`)).data.status === 'CANCELED', 'status Cancelada');
  ok((await admin.post('/api/appointments', { ...base, startAt: iso(at(6, 6)), endAt: iso(at(6, 7)) })).status === 200, 'horário de visita cancelada fica livre');
  ok((await carlos.post(`/api/appointments/${dup.data.id}/action`, { action: 'not_done', reason: 'Cliente ausente' })).status === 200, 'registra visita não realizada');

  console.log('\n# Lembretes automáticos');
  const cron = await fetch(`${BASE}/api/cron/lembretes`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET || 'troque-este-segredo'}` } });
  ok(cron.status === 200, 'rota de lembretes protegida responde com o segredo');
  ok((await fetch(`${BASE}/api/cron/lembretes`)).status === 401, 'rota de lembretes sem segredo é bloqueada');
  let lateA;
  for (let k = 0; k < 20 && !lateA; k++) {
    const st = Date.now() - (40 + k * 20) * 60000;
    const r = await admin.post('/api/appointments', { ...base, employeeId: anaEmp.id, startAt: iso(new Date(st)), endAt: iso(new Date(st + 10 * 60000)) });
    if (r.status === 200) lateA = r.data;
  }
  await fetch(`${BASE}/api/cron/lembretes`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET || 'troque-este-segredo'}` } });
  ok((await ana.get('/api/notifications')).data.items.some((n) => n.type === 'LATE' && n.appointmentId === lateA.id), 'alerta de visita atrasada enviado');
  ok((await admin.get('/api/appointments?status=LATE')).data.some((a) => a.id === lateA.id), 'filtro de atrasadas funciona');

  console.log('\n# Relatórios e painel');
  const q = `from=${iso(at(-60, 0))}&to=${iso(at(30, 0))}`;
  for (const t of ['period', 'completed', 'pending', 'canceled', 'not_done', 'productivity', 'completion_rate']) {
    const r = await manager.get(`/api/reports?report=${t}&${q}`);
    ok(r.status === 200 && r.data.summary, `relatório "${t}"`);
  }
  ok((await manager.get(`/api/reports?report=client_history&${q}`)).status === 400, 'histórico por cliente exige cliente');
  const ch = await manager.get(`/api/reports?report=client_history&clientId=${clientId}&${q}`);
  ok(ch.status === 200 && ch.data.rows.every((r) => r.client.startsWith('Cliente Teste')), 'histórico por cliente filtra corretamente');
  const comp = await manager.get(`/api/reports?report=completed&${q}`);
  ok(comp.data.rows.every((r) => r.status === 'COMPLETED'), 'relatório de realizadas só traz concluídas');
  const byCity = await manager.get(`/api/reports?report=period&city=Marab&${q}`);
  ok(byCity.data.rows.length > 0 && byCity.data.rows.every((r) => r.city === 'Marabá'), 'filtro por cidade');
  const dash = await manager.get(`/api/dashboard?from=${iso(at(-30, 0))}&to=${iso(at(30, 0))}&todayStart=${iso(at(0, 0))}&todayEnd=${iso(at(1, 0))}&tz=America/Sao_Paulo&granularity=month`);
  ok(dash.status === 200 && dash.data.kpis.total > 0 && dash.data.series.length > 0, 'painel com indicadores e séries');

  console.log('\n# Usuários');
  const email = `novo${Date.now()}@empresa.com`;
  ok((await admin.post('/api/users', { name: 'Novo Func', email, role: 'EMPLOYEE', password: 'curta' })).status === 400, 'senha fraca rejeitada');
  const nu = await admin.post('/api/users', { name: 'Novo Func', email, role: 'EMPLOYEE', password: 'Senha1234', phone: '94988887777', position: 'Técnico' });
  ok(nu.status === 200 && nu.data.employee, 'admin cria funcionário');
  const nf = session();
  ok(await nf.login(email, 'Senha1234'), 'novo funcionário faz login');
  ok((await admin.del(`/api/users/${nu.data.id}`)).status === 200, 'admin desativa usuário');
  ok((await nf.get('/api/auth/me')).status === 401, 'sessão do usuário desativado é invalidada');
  ok(!(await nf.login(email, 'Senha1234')), 'usuário desativado não entra');

  console.log('\n# Senha e sessão');
  const tmp = session();
  ok(await tmp.login(aU.data.email, 'Func@1234'), 'login em segundo dispositivo');
  ok((await ana.post('/api/auth/password', { current: 'errada', password: 'NovaSenha1' })).status === 400, 'exige senha atual correta');
  ok((await ana.post('/api/auth/password', { current: 'Func@1234', password: 'NovaSenha1' })).status === 200, 'troca de senha');
  ok((await tmp.get('/api/auth/me')).status === 401, 'outras sessões são encerradas após troca de senha');
  ok((await ana.get('/api/auth/me')).status === 200, 'sessão atual continua válida');
  ok((await ana.post('/api/auth/password', { current: 'NovaSenha1', password: 'Func@1234' })).status === 200, 'senha restaurada');

  console.log('\n# Separação por empresa');
  const other = session();
  const reg = await other.post('/api/auth/register', { companyName: 'Outra Empresa', name: 'Dono', email: `dono${Date.now()}@outra.com`, password: 'Senha1234' });
  ok(reg.status === 200, 'nova empresa se cadastra');
  ok((await other.get('/api/clients')).data.total === 0, 'nova empresa não vê clientes de outra');
  ok((await other.get(`/api/clients/${clientId}`)).status === 404, 'não acessa cliente de outra empresa por ID');
  ok((await other.get(`/api/appointments/${id}`)).status === 404, 'não acessa visita de outra empresa por ID');
  ok((await other.post('/api/appointments', { ...base, startAt: iso(at(9, 6)), endAt: iso(at(9, 7)) })).status === 400, 'não agenda com cliente/funcionário de outra empresa');
  ok((await other.get(`/api/attachments/${up.data[0].id}`)).status === 404, 'não baixa anexo de outra empresa');

  console.log('\n# Recuperação de senha');
  ok((await anon.post('/api/auth/forgot', { email: aU.data.email })).status === 200, '"esqueci minha senha" responde');
  ok((await anon.post('/api/auth/forgot', { email: `naoexiste${stamp}@x.com` })).status === 200, 'não revela se o e-mail existe');
  ok((await carlos.post(`/api/users/${aU.data.id}/reset-link`)).status === 403, 'funcionário não gera link de redefinição');
  const rl = await admin.post(`/api/users/${aU.data.id}/reset-link`);
  ok(rl.status === 200 && rl.data.link.includes('/redefinir-senha?token='), 'admin gera link de redefinição');
  const token = new URL(rl.data.link).searchParams.get('token');
  ok((await anon.get(`/api/auth/reset?token=${token}`)).data?.email === aU.data.email, 'link válido mostra a conta');
  ok((await anon.post('/api/auth/reset', { token, password: 'fraca' })).status === 400, 'rejeita senha fraca');
  ok((await anon.post('/api/auth/reset', { token, password: 'Redefinida1' })).status === 200, 'redefine a senha pelo link');
  ok((await anon.post('/api/auth/reset', { token, password: 'Outra12345' })).status === 400, 'link não pode ser usado duas vezes');
  ok((await ana.get('/api/auth/me')).status === 401, 'sessões antigas são encerradas após redefinir');
  ok(await ana.login(aU.data.email, 'Redefinida1'), 'entra com a nova senha');
  ok((await anon.get('/api/auth/reset?token=' + 'x'.repeat(40))).status === 400, 'token inválido é rejeitado');

  console.log('\n# Fuso horário da empresa');
  const st = (await admin.get('/api/settings')).data.company;
  ok(st.timezone === 'America/Sao_Paulo', 'fuso padrão é o de Brasília');
  ok((await admin.put('/api/settings', { ...st, timezone: 'Lua/Base' })).status === 400, 'rejeita fuso inválido');
  ok((await admin.put('/api/settings', { ...st, timezone: 'America/Manaus' })).status === 200, 'altera o fuso');
  ok((await admin.get('/api/auth/me')).data.company.timezone === 'America/Manaus', 'fuso aparece na sessão');
  await admin.put('/api/settings', { ...st, timezone: 'America/Sao_Paulo' });
  const tzc = session();
  await tzc.post('/api/auth/register', { companyName: 'Empresa Fuso', name: 'Dono Fuso', email: `fuso${stamp}@x.com`, password: 'Senha1234', timezone: 'America/Rio_Branco' });
  ok((await tzc.get('/api/auth/me')).data?.company.timezone === 'America/Rio_Branco', 'cadastro usa o fuso do navegador');

  console.log('\n# Notificações push');
  const pi = (await ana.get('/api/push')).data;
  ok(pi.enabled === !!process.env.VAPID_PUBLIC_KEY, 'informa se o push está configurado');
  if (pi.enabled) {
    ok(typeof pi.publicKey === 'string' && pi.publicKey.length > 40, 'entrega a chave pública');
    const endpoint = `https://push.example.com/teste-${stamp}`;
    ok((await ana.post('/api/push', { endpoint: 'http://inseguro.com/x', keys: { p256dh: 'a', auth: 'b' } })).status === 400, 'rejeita endereço sem HTTPS');
    ok((await ana.post('/api/push', { endpoint, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } })).status === 200, 'registra o aparelho');
    ok((await ana.get('/api/push')).data.devices === 1, 'aparelho fica vinculado ao usuário');
    ok((await ana.post('/api/push', { test: true })).status === 200, 'envio de teste não derruba a API');
    ok((await ana.post('/api/push', {})).status === 400, 'inscrição incompleta é rejeitada');
  }

  console.log('\n# Uso offline (ações enviadas depois)');
  const off = await admin.post('/api/appointments', { ...base, employeeId: anaEmp.id, startAt: iso(at(0, 5, 10)), endAt: iso(at(0, 5, 40)) });
  ok(off.status === 200, 'cria visita para teste offline');
  const oid = off.data.id;
  const twoHoursAgo = new Date(Date.now() - 2 * 3600_000);
  ok((await ana.post(`/api/appointments/${oid}/action`, { action: 'confirm', occurredAt: iso(new Date(Date.now() + 3600_000)) })).status === 400, 'rejeita horário no futuro');
  ok((await ana.post(`/api/appointments/${oid}/action`, { action: 'confirm', occurredAt: iso(new Date(Date.now() - 100 * 3600_000)) })).status === 400, 'rejeita ação com mais de 72h');
  ok((await admin.post(`/api/appointments/${oid}/action`, { action: 'cancel', reason: 'teste', occurredAt: iso(twoHoursAgo) })).status === 400, 'cancelamento não aceita horário anterior');
  ok((await ana.post(`/api/appointments/${oid}/action`, { action: 'start', geo: { latitude: -6.07, longitude: -49.9, accuracy: 10 }, occurredAt: iso(twoHoursAgo) })).status === 200, 'aceita início feito sem sinal');
  ok((await ana.post(`/api/appointments/${oid}/action`, { action: 'finish', report: 'Feito sem sinal', result: 'SUCCESS', occurredAt: iso(new Date(Date.now() - 3600_000)) })).status === 200, 'aceita finalização feita sem sinal');
  const od = (await admin.get(`/api/appointments/${oid}`)).data;
  ok(Math.abs(new Date(od.execution.startedAt) - twoHoursAgo) < 1000, 'grava o horário real do início');
  ok(od.execution.offlineSynced === true, 'visita marcada como sincronizada depois');
  ok(od.history.some((h) => h.action.includes('(sem conexão)') && h.details?.registradoSemConexao), 'histórico indica que foi feito sem conexão');
  ok(od.status === 'COMPLETED', 'status final correto');

  console.log('\n# Localização de endereço');
  ok((await carlos.get('/api/geocode?q=Rua+Teste+1+Parauapebas')).status === 403, 'funcionário não usa o localizador');
  ok((await admin.get('/api/geocode?q=ab')).status === 400, 'exige endereço preenchido');
  const gc = await admin.get('/api/geocode?q=' + encodeURIComponent('Avenida Paulista, 1000, São Paulo, SP'));
  ok(gc.status === 200 ? Math.abs(gc.data.lat + 23.56) < 0.1 : [404, 503].includes(gc.status) && !!gc.data.error, `localiza endereço ou explica a falha (${gc.status})`);

  console.log('\n# Auditoria e backup');
  const aud = (await admin.get('/api/audit')).data;
  ok(aud.total > 0 && aud.items.some((l) => l.action === 'LOGIN'), 'auditoria registra logins e alterações');
  const bk = await admin.get('/api/backup');
  ok(bk.status === 200, 'backup JSON exportado');

  console.log(`\nResultado: ${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
