// Teste de interface com Playwright (desktop + celular). Requer servidor rodando com o seed.
// Uso: BASE_URL=http://localhost:3000 SHOTS=tests/screens node tests/ui.test.mjs
import { createRequire } from 'module';
import fs from 'fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const SHOTS = process.env.SHOTS || 'tests/screens';
fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘', m); };
const errors = [];
const watch = (page, tag) => {
  page.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/viacep|maps\.google|Failed to load resource|ERR_INTERNET_DISCONNECTED|Failed to fetch RSC payload/.test(m.text())) errors.push(`[${tag}] ${m.text()}`); });
};
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });

(async () => {
  const browser = await chromium.launch();

  console.log('\n# Desktop — administrador');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', geolocation: { latitude: -6.0679, longitude: -49.9022 }, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  watch(page, 'desktop');
  await page.goto(BASE + '/dashboard');
  ok(page.url().includes('/login'), 'redireciona para o login sem sessão');
  await page.fill('#email', 'admin@empresa.com');
  await page.fill('#password', 'Admin@123');
  await page.click('button:has-text("Entrar")');
  await page.waitForURL('**/dashboard');
  await page.getByText('Total no período').waitFor();
  await page.waitForSelector('.recharts-bar-rectangle', { timeout: 10000 });
  ok(true, 'painel carrega com indicadores e gráficos');
  await shot(page, '01-painel');

  await page.goto(BASE + '/agenda');
  await page.locator('button:has-text("Semana")').click();
  await page.waitForTimeout(800);
  await shot(page, '02-agenda-semana');
  await page.locator('button[role=tab]:has-text("Mês")').click();
  await page.waitForTimeout(800);
  ok(await page.locator('.grid-cols-7 button').count() > 0, 'calendário mensal mostra visitas');
  await shot(page, '03-agenda-mes');
  await page.locator('.grid-cols-7 button').first().click();
  await page.getByText('Abrir visita completa').waitFor();
  ok(true, 'clicar na visita abre os detalhes');
  await page.keyboard.press('Escape');
  await page.locator('button[role=tab]:has-text("Dia")').click();
  await page.waitForTimeout(500);
  await shot(page, '04-agenda-dia');

  // Cadastro de cliente pela interface
  await page.goto(BASE + '/clientes/novo');
  await page.locator('label:has-text("Nome ou razão social") + input').fill('Padaria UI Teste');
  await page.locator('label:has-text("CPF ou CNPJ") + input').fill('11444777000161');
  ok((await page.locator('label:has-text("CPF ou CNPJ") + input').inputValue()) === '11.444.777/0001-61', 'máscara de CNPJ aplicada');
  await page.locator('label:has-text("Telefone") + input').first().fill('94991112233');
  await page.locator('label:has-text("Cidade") + input').fill('Parauapebas');
  await page.locator('label:has-text("Rua") + input').fill('Rua das Flores');
  await page.locator('label:has-text("Número") + input').fill('10');
  await page.click('button:has-text("Salvar cliente")');
  await page.waitForURL(/\/clientes\/[a-z0-9]+$/);
  await page.getByRole('heading', { name: 'Padaria UI Teste' }).waitFor();
  ok(true, 'cliente cadastrado pela interface');
  const clientUrl = page.url();

  // Agendamento pela interface
  await page.click('a:has-text("Agendar visita")');
  await page.waitForURL('**/visitas/nova**');
  await page.getByText('Disponibilidade da equipe').waitFor();
  const d = new Date(); d.setDate(d.getDate() + 10 + (Math.floor(Date.now() / 1000) % 300));
  const ds = d.toISOString().slice(0, 10);
  await page.locator('input[type=date]').fill(ds);
  await page.locator('input[type=time]').first().fill('05:30');
  await page.locator('label:has-text("Responsável pela visita") + select').selectOption({ index: 1 });
  await page.locator('label:has-text("Assunto ou motivo") + input').fill('Instalação de equipamento (UI)');
  await page.waitForTimeout(600);
  await shot(page, '05-novo-agendamento');
  await page.click('button:has-text("Agendar visita")');
  await page.waitForURL(/\/visitas\/[a-z0-9]+$/);
  await page.getByText('Instalação de equipamento (UI)').waitFor();
  ok(true, 'visita agendada pela interface');
  await shot(page, '06-detalhe-visita');
  const visitUrl = page.url();

  // Conflito pela interface: mesmo horário e funcionário
  await page.goto(BASE + '/visitas/nova');
  await page.getByText('Disponibilidade da equipe').waitFor();
  await page.locator('input[type=date]').fill(ds);
  await page.locator('input[type=time]').first().fill('05:30');
  await page.locator('label:has-text("Responsável pela visita") + select').selectOption({ index: 1 });
  await page.waitForTimeout(800);
  ok(await page.getByText('Conflito de horário').isVisible(), 'formulário alerta conflito de horário');

  // Reagendar e duplicar pela interface
  await page.goto(visitUrl);
  await page.click('button:has-text("Reagendar")');
  await page.locator('[role=dialog] input[type=time]').first().fill('04:00');
  await page.click('[role=dialog] button:has-text("Confirmar")');
  await page.getByText('Visita reagendada', { exact: false }).first().waitFor();
  ok(true, 'reagendamento pela interface');

  await page.goto(BASE + '/visitas');
  await page.waitForSelector('table tbody tr');
  ok(await page.locator('table tbody tr').count() > 0, 'lista de visitas com filtros');
  await shot(page, '07-lista-visitas');

  await page.goto(BASE + '/relatorios');
  await page.getByText('Produtividade por funcionário').first().waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Excel")')]);
  ok(download.suggestedFilename().endsWith('.xlsx'), 'exporta relatório em Excel');
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("PDF")')]);
  ok(pdf.suggestedFilename().endsWith('.pdf'), 'exporta relatório em PDF');
  await shot(page, '08-relatorios');

  for (const [path, name] of [['/clientes', '09-clientes'], ['/funcionarios', '10-funcionarios'], ['/usuarios', '11-usuarios'], ['/configuracoes', '12-configuracoes'], ['/auditoria', '13-auditoria'], ['/notificacoes', '14-notificacoes']]) {
    await page.goto(BASE + path);
    await page.waitForLoadState('networkidle');
    await shot(page, name);
  }
  await page.goto(clientUrl);
  await page.getByText('Histórico de visitas').waitFor();
  ok(await page.getByText('Instalação de equipamento (UI)').isVisible(), 'histórico do cliente mostra a visita');
  await shot(page, '15-cliente');

  // Tema escuro
  await page.goto(BASE + '/dashboard');
  await page.click('button[aria-label="Alternar tema"]');
  ok(await page.evaluate(() => document.documentElement.classList.contains('dark')), 'tema escuro ativado');
  await page.waitForSelector('.recharts-bar-rectangle');
  await shot(page, '16-painel-escuro');
  await page.reload();
  ok(await page.evaluate(() => document.documentElement.classList.contains('dark')), 'tema escuro permanece após recarregar');
  await page.click('button[aria-label="Alternar tema"]');

  // Garante uma visita de hoje, ainda não iniciada, para o funcionário Carlos
  const emps = await (await page.request.get(BASE + '/api/employees')).json();
  const carlos = emps.find((e) => e.name.startsWith('Carlos'));
  const cli = (await (await page.request.get(BASE + '/api/clients?limit=1')).json()).items[0];
  let created = false;
  for (let k = 0; k < 40 && !created; k++) {
    const st = new Date(); st.setHours(0, 0, 0, 0); st.setMinutes(k * 30 + 5);
    const r = await page.request.post(BASE + '/api/appointments', { data: { clientId: cli.id, employeeId: carlos.id, startAt: st.toISOString(), endAt: new Date(+st + 20 * 60000).toISOString(), type: 'Visita técnica', address: 'Rua Teste, 1 - Parauapebas/PA', subject: 'Visita para teste no celular' } });
    created = r.ok();
  }
  ok(created, 'cria visita de hoje para o teste no celular');
  // Segunda visita, para o teste sem sinal
  let offlineId = null;
  for (let k = 0; k < 40 && !offlineId; k++) {
    const st = new Date(); st.setHours(0, 0, 0, 0); st.setMinutes(k * 30 + 20);
    const r = await page.request.post(BASE + '/api/appointments', { data: { clientId: cli.id, employeeId: carlos.id, startAt: st.toISOString(), endAt: new Date(+st + 5 * 60000).toISOString(), type: 'Visita técnica', address: 'Rua Teste, 1 - Parauapebas/PA', subject: 'Visita sem sinal (UI)' } });
    if (r.ok()) offlineId = (await r.json()).id;
  }
  await ctx.close();

  console.log('\n# Celular — funcionário');
  const m = await browser.newContext({ ...devices['iPhone 13'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', geolocation: { latitude: -6.07, longitude: -49.9 }, permissions: ['geolocation'] });
  const mp = await m.newPage();
  watch(mp, 'mobile');
  await mp.goto(BASE + '/login');
  await mp.fill('#email', 'carlos@empresa.com');
  await mp.fill('#password', 'Func@1234');
  await mp.click('button:has-text("Entrar")');
  await mp.waitForURL('**/minha-agenda');
  await mp.getByText('Minha agenda de hoje').waitFor();
  ok(true, 'funcionário cai na tela simplificada');
  await shot(mp, '20-mobile-minha-agenda');
  await mp.goto(BASE + '/dashboard');
  ok(mp.url().includes('/minha-agenda'), 'funcionário é bloqueado no painel administrativo');
  await mp.goto(BASE + '/clientes');
  ok(mp.url().includes('/minha-agenda'), 'funcionário é bloqueado na lista de clientes');

  // Inicia uma visita pela lista (botão de play)
  await mp.getByText('Minha agenda de hoje').waitFor();
  const startBtn = mp.locator('button[aria-label^="Iniciar visita"]').first();
  await startBtn.waitFor({ timeout: 8000 }).catch(() => {});
  if (await startBtn.count()) {
    await startBtn.click();
    await mp.getByText('Em andamento').first().waitFor({ timeout: 15000 });
    ok(true, 'inicia visita com um toque (GPS)');
    await shot(mp, '21-mobile-em-andamento');
    await mp.click('a:has-text("Finalizar visita")');
    await mp.getByRole('dialog').waitFor();
    await mp.locator('[role=dialog] textarea').first().fill('Atendimento realizado pelo celular.');
    await shot(mp, '22-mobile-finalizar');
    await mp.click('[role=dialog] button:has-text("Concluir visita")');
    await mp.getByText('Execução da visita').waitFor({ timeout: 15000 });
    ok(await mp.getByText('-6.07000', { exact: false }).isVisible(), 'GPS registrado no início');
    ok(true, 'finaliza visita pelo celular');
    await shot(mp, '23-mobile-concluida');
  } else ok(false, 'havia visita para iniciar hoje');

  console.log('\n# Celular — sem sinal');
  if (offlineId) {
    // abre as telas com sinal (ficam salvas no aparelho)
    await mp.goto(BASE + '/minha-agenda');
    await mp.evaluate(() => navigator.serviceWorker.ready);
    await mp.reload();
    await mp.getByText('Minha agenda de hoje').waitFor();
    await mp.goto(BASE + `/visitas/${offlineId}`);
    await mp.getByText('Visita sem sinal (UI)').first().waitFor();
    ok(await mp.evaluate(() => !!navigator.serviceWorker.controller), 'app instalado controla as páginas (service worker)');
    await m.setOffline(true);
    await mp.goto(BASE + '/minha-agenda');
    await mp.getByTestId('offline-agenda').waitFor({ timeout: 10000 });
    ok(true, 'sem sinal: agenda abre com os dados salvos');
    await shot(mp, '26-offline-agenda');
    await mp.goto(BASE + `/visitas/${offlineId}`);
    await mp.getByTestId('offline-visit').waitFor({ timeout: 10000 });
    ok(true, 'sem sinal: visita abre com os dados salvos');
    await mp.click('button:has-text("Iniciar visita")');
    await mp.getByText('ação salva no aparelho').first().waitFor({ timeout: 15000 });
    ok(await mp.getByText('Em andamento').first().isVisible(), 'inicia a visita sem sinal (fica na fila)');
    await mp.click('button:has-text("Finalizar visita")');
    await mp.getByRole('dialog').waitFor();
    await mp.locator('[role=dialog] textarea').first().fill('Visita feita em área sem sinal.');
    await mp.click('[role=dialog] button:has-text("Concluir visita")');
    await mp.getByTestId('offline-banner').getByText('2 ações aguardando').waitFor({ timeout: 10000 });
    ok(true, 'finaliza sem sinal: 2 ações aguardando envio');
    await shot(mp, '27-offline-fila');
    await m.setOffline(false);
    await mp.getByText('feitas sem sinal foram enviadas').first().waitFor({ timeout: 40000 });
    ok(true, 'sinal volta: ações enviadas automaticamente');
    const sv = await (await mp.request.get(BASE + `/api/appointments/${offlineId}`)).json();
    ok(sv.status === 'COMPLETED' && sv.execution.offlineSynced && sv.history.some((h) => h.action.includes('sem conexão')), 'servidor registra a visita concluída, com horário real e indicação "sem conexão"');
    await mp.getByText('Execução da visita').waitFor({ timeout: 10000 });
    await shot(mp, '28-offline-sincronizado');
  } else ok(false, 'havia visita para o teste sem sinal');

  await mp.goto(BASE + '/agenda');
  await mp.waitForTimeout(800);
  await shot(mp, '24-mobile-calendario');
  await mp.click('button[aria-label="Abrir menu"]');
  await mp.waitForTimeout(300);
  ok(!(await mp.getByText('Usuários e permissões').count()), 'menu do funcionário sem itens administrativos');
  await shot(mp, '25-mobile-menu');
  await m.close();

  console.log('\n# Celular — gestor');
  const g = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const gp = await g.newPage();
  watch(gp, 'mobile-gestor');
  await gp.goto(BASE + '/login');
  await gp.fill('#email', 'gerente@empresa.com');
  await gp.fill('#password', 'Gerente@123');
  await gp.click('button:has-text("Entrar")');
  await gp.waitForURL('**/dashboard');
  await gp.waitForSelector('.recharts-bar-rectangle');
  await shot(gp, '30-mobile-painel');
  await gp.goto(BASE + '/visitas/nova');
  await gp.getByText('Disponibilidade da equipe').waitFor();
  await shot(gp, '31-mobile-agendar');
  await g.close();

  await browser.close();
  console.log('\nErros no console:', errors.length ? '\n' + errors.join('\n') : 'nenhum');
  ok(errors.length === 0, 'sem erros de JavaScript nas páginas');
  console.log(`\nResultado: ${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
