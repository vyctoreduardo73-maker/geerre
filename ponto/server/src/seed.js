// Dados iniciais. Uso:
//   node src/seed.js            -> cria apenas o administrador geral (SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD)
//   node src/seed.js --demo     -> cria também uma empresa de demonstração com histórico de 30 dias
import { migrate, pool, one, tx } from './db.js';
import { hashPassword, sha256 } from './lib/crypto.js';
import { zoned, addDays, localToUtc, weekdayOf } from './lib/time.js';

export async function seed({ demo = false, superEmail, superPassword, quiet = false } = {}) {
  await migrate();
  const log = (...a) => !quiet && console.log(...a);
  const prod = process.env.NODE_ENV === 'production';
  superEmail ||= process.env.SUPERADMIN_EMAIL || 'admin@ponto.local';
  superPassword ||= process.env.SUPERADMIN_PASSWORD || (prod ? '' : 'Admin@2026');
  if (!(await one('SELECT 1 FROM users WHERE lower(email)=lower($1)', [superEmail]))) {
    if (prod && !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,}$/.test(superPassword)) {
      throw new Error('Em produção defina SUPERADMIN_PASSWORD (mín. 10 caracteres, com maiúscula, minúscula e número).');
    }
    await one(`INSERT INTO users(role, name, email, password_hash, must_change_password) VALUES ('superadmin','Administrador Geral',$1,$2,$3) RETURNING id`,
      [superEmail, await hashPassword(superPassword), prod]);
    log(`Administrador geral: ${superEmail}${prod ? ' (troca de senha exigida no primeiro acesso)' : ` / ${superPassword}`}`);
  }
  if (!demo) return null;
  if (prod && process.env.ALLOW_DEMO !== 'true') throw new Error('Dados de demonstração bloqueados em produção (defina ALLOW_DEMO=true para forçar).');
  if (await one("SELECT 1 FROM companies WHERE cnpj='11222333000181'")) { log('Empresa demo já existe.'); return null; }

  const pw = await hashPassword('Senha@123');
  return tx(async (c) => {
    const ins = async (sql, p) => (await c.query(sql, p)).rows[0];
    const co = await ins(`INSERT INTO companies(name, cnpj, email, phone, address, require_admin_2fa) VALUES
      ('Construtora Horizonte Ltda', '11222333000181', 'rh@horizonte.com.br', '(11) 3000-1000', 'Av. Paulista, 1000 - Bela Vista, São Paulo - SP', false) RETURNING *`);
    const dep = {};
    for (const n of ['Administrativo', 'Operações', 'Engenharia', 'Financeiro']) dep[n] = (await ins('INSERT INTO departments(company_id,name) VALUES ($1,$2) RETURNING id', [co.id, n])).id;
    const br = {};
    for (const [n, a] of [['Matriz', 'Av. Paulista, 1000 - São Paulo'], ['Filial Campinas', 'Av. Norte-Sul, 500 - Campinas'], ['Obra Pinheiros', 'R. dos Pinheiros, 870 - São Paulo']]) {
      br[n] = (await ins('INSERT INTO branches(company_id,name,address) VALUES ($1,$2,$3) RETURNING id', [co.id, n, a])).id;
    }
    const loc = {};
    loc.matriz = await ins(`INSERT INTO locations(company_id,branch_id,name,address,lat,lng,radius_m,applies_to_all) VALUES ($1,$2,'Matriz - Paulista','Av. Paulista, 1000',-23.564421,-46.652492,100,true) RETURNING *`, [co.id, br.Matriz]);
    loc.campinas = await ins(`INSERT INTO locations(company_id,branch_id,name,address,lat,lng,radius_m) VALUES ($1,$2,'Filial Campinas','Av. Norte-Sul, 500',-22.894157,-47.054382,150) RETURNING *`, [co.id, br['Filial Campinas']]);
    loc.obra = await ins(`INSERT INTO locations(company_id,branch_id,name,address,lat,lng,radius_m) VALUES ($1,$2,'Obra Pinheiros','R. dos Pinheiros, 870',-23.565901,-46.684713,200) RETURNING *`, [co.id, br['Obra Pinheiros']]);
    await c.query('INSERT INTO location_departments(location_id, department_id) VALUES ($1,$2)', [loc.obra.id, dep['Operações']]);

    const wk = (d, s, e, bs, be) => Object.fromEntries(d.map((x) => [x, { start: s, end: e, break_start: bs, break_end: be }]));
    const sch = {};
    sch.com = (await ins(`INSERT INTO schedules(company_id,name,type,config) VALUES ($1,'Comercial (seg-sex 08-17)','weekly',$2) RETURNING id`, [co.id, JSON.stringify({ days: wk([1, 2, 3, 4, 5], '08:00', '17:00', '12:00', '13:00') })])).id;
    sch.sab = (await ins(`INSERT INTO schedules(company_id,name,type,config) VALUES ($1,'Seg-sáb 44h','weekly',$2) RETURNING id`, [co.id, JSON.stringify({ days: { ...wk([1, 2, 3, 4, 5], '07:00', '16:00', '11:00', '12:00'), 6: { start: '07:00', end: '11:00' } } })])).id;
    sch.d1236 = (await ins(`INSERT INTO schedules(company_id,name,type,config) VALUES ($1,'12x36 diurno','12x36',$2) RETURNING id`, [co.id, JSON.stringify({ start: '07:00', end: '19:00', break_min: 60, anchor_date: '2026-01-01' })])).id;
    sch.noite = (await ins(`INSERT INTO schedules(company_id,name,type,config) VALUES ($1,'Noturno (22h-06h)','weekly',$2) RETURNING id`, [co.id, JSON.stringify({ days: wk([1, 2, 3, 4, 5], '22:00', '06:00', '02:00', '03:00') })])).id;
    sch.flex = (await ins(`INSERT INTO schedules(company_id,name,type,config) VALUES ($1,'Flexível 8h','flexible',$2) RETURNING id`, [co.id, JSON.stringify({ daily_minutes: 480, break_min: 60, days: [1, 2, 3, 4, 5], window_start: '06:00', window_end: '22:00' })])).id;

    for (const [d, n] of [['2026-01-01', 'Confraternização Universal'], ['2026-04-03', 'Sexta-feira Santa'], ['2026-04-21', 'Tiradentes'], ['2026-05-01', 'Dia do Trabalho'],
      ['2026-09-07', 'Independência do Brasil'], ['2026-10-12', 'Nossa Senhora Aparecida'], ['2026-11-02', 'Finados'], ['2026-11-15', 'Proclamação da República'],
      ['2026-11-20', 'Dia da Consciência Negra'], ['2026-12-25', 'Natal']]) {
      await c.query('INSERT INTO holidays(company_id,date,name) VALUES ($1,$2,$3)', [co.id, d, n]);
    }

    const people = [
      ['Ana Paula Ribeiro', '52998224725', '1001', 'Gerente Administrativa', 'Administrativo', 'Matriz', sch.com, 'manager', 'gestora@horizonte.com.br'],
      ['Bruno Henrique Souza', '11144477735', '1002', 'Analista Financeiro', 'Financeiro', 'Matriz', sch.com, 'employee', 'funcionario@horizonte.com.br'],
      ['Carla Mendes Oliveira', '39053344705', '1003', 'Assistente Administrativa', 'Administrativo', 'Matriz', sch.com, 'employee', 'carla@horizonte.com.br'],
      ['Diego Martins Costa', '86288366757', '1004', 'Mestre de Obras', 'Operações', 'Obra Pinheiros', sch.sab, 'employee', 'diego@horizonte.com.br'],
      ['Eduarda Lima Santos', '71428793860', '1005', 'Engenheira Civil', 'Engenharia', 'Obra Pinheiros', sch.flex, 'employee', 'eduarda@horizonte.com.br'],
      ['Felipe Araújo Rocha', '04827517091', '1006', 'Vigilante', 'Operações', 'Matriz', sch.d1236, 'employee', 'felipe@horizonte.com.br'],
      ['Gabriela Torres Nunes', '35632514059', '1007', 'Operadora Noturna', 'Operações', 'Filial Campinas', sch.noite, 'employee', 'gabriela@horizonte.com.br'],
      ['Henrique Alves Pereira', '27409848002', '1008', 'Auxiliar de Obras', 'Operações', 'Obra Pinheiros', sch.sab, 'employee', 'henrique@horizonte.com.br'],
      ['Isabela Moreira Dias', '83519264001', '1009', 'Analista de RH', 'Administrativo', 'Matriz', sch.com, 'employee', 'isabela@horizonte.com.br'],
      ['João Victor Barbosa', '92658361000', '1010', 'Estagiário', 'Engenharia', 'Matriz', null, 'employee', 'joao@horizonte.com.br'],
    ];
    const emps = [];
    let managerId = null;
    // admissão logo antes do histórico gerado, para que o banco de horas reflita apenas dados de demonstração
    const admission = addDays(zoned(Date.now(), co.timezone).date, -31);
    for (const [name, cpf, reg, pos, d, b, s, role, email] of people) {
      const e = await ins(`INSERT INTO employees(company_id, full_name, cpf, registration, email, position, department_id, branch_id, admission_date, schedule_id, manager_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [co.id, name, cpf, reg, email, pos, dep[d], br[b], admission, s, role === 'manager' ? null : managerId]);
      if (role === 'manager') managerId = e.id;
      await c.query('INSERT INTO users(company_id, role, name, email, password_hash, employee_id) VALUES ($1,$2,$3,$4,$5,$6)', [co.id, role, name, email, pw, e.id]);
      emps.push(e);
    }
    await c.query('INSERT INTO location_employees(location_id, employee_id) VALUES ($1,$2)', [loc.campinas.id, emps[6].id]);
    await c.query(`INSERT INTO users(company_id, role, name, email, password_hash) VALUES ($1,'company_admin','RH Horizonte','rh@horizonte.com.br',$2)`, [co.id, pw]);
    await c.query(`INSERT INTO users(company_id, role, name, email, password_hash, kiosk_location_id) VALUES ($1,'kiosk','Terminal Matriz','terminal@horizonte.com.br',$2,$3)`, [co.id, pw, loc.matriz.id]);

    // ---------------- histórico de 30 dias (dados de demonstração)
    const tz = co.timezone;
    const today = zoned(Date.now(), tz).date;
    const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const events = [];
    const locFor = (e) => (e.branch_id === br['Obra Pinheiros'] ? loc.obra : e.branch_id === br['Filial Campinas'] ? loc.campinas : loc.matriz);
    const { expectedFor } = await import('./lib/journey.js');
    const schedRows = new Map((await c.query('SELECT * FROM schedules WHERE company_id=$1', [co.id])).rows.map((s) => [s.id, s]));
    const hol = new Map((await c.query('SELECT date,name FROM holidays WHERE company_id=$1', [co.id])).rows.map((h) => [h.date, h.name]));
    for (let i = 30; i >= 1; i--) {
      const date = addDays(today, -i);
      for (const e of emps) {
        if (!e.schedule_id) continue;
        const exp = expectedFor(schedRows.get(e.schedule_id), date, hol);
        if (!exp.workday) continue;
        if (Math.random() < 0.05) continue; // falta
        const late = Math.random() < 0.15 ? rnd(12, 40) : rnd(-8, 6);
        const start = exp.flexible ? rnd(7 * 60, 10 * 60) : exp.start + late;
        const total = exp.flexible ? 480 + rnd(-20, 60) : (exp.end - exp.start) + (Math.random() < 0.2 ? rnd(15, 90) : rnd(-5, 8)) - late;
        const brk = exp.breakMin || 0;
        const breakAt = start + Math.round((total - brk) / 2);
        const marks = brk > 0 ? [['entry', start], ['break_out', breakAt], ['break_in', breakAt + brk + rnd(-3, 4)], ['exit', start + total]] : [['entry', start], ['exit', start + total]];
        const l = locFor(e);
        for (const [type, min] of marks) {
          events.push({ e, type, at: localToUtc(date, min, tz), date, l });
        }
      }
    }
    events.sort((a, b) => a.at - b.at);
    let prev = '0'.repeat(64); let nsr = 0;
    for (const ev of events) {
      nsr++;
      const lat = ev.l.lat + (Math.random() - 0.5) * 0.0006; const lng = ev.l.lng + (Math.random() - 0.5) * 0.0006;
      const hash = sha256([prev, co.id, ev.e.id, nsr, ev.type, ev.at.toISOString(), lat, lng].join('|'));
      const protocol = `${zoned(ev.at, tz).date.replace(/-/g, '')}-${String(nsr).padStart(9, '0')}-${hash.slice(0, 6).toUpperCase()}`;
      await c.query(`INSERT INTO punches(company_id, employee_id, nsr, protocol, type, punched_at, work_date, source, location_id, location_name, lat, lng, accuracy_m,
        distance_m, face_distance, liveness_score, prev_hash, hash, ip) VALUES ($1,$2,$3,$4,$5,$6,$7,'facial',$8,$9,$10,$11,$12,$13,0.32,1,$14,$15,'127.0.0.1')`,
      [co.id, ev.e.id, nsr, protocol, ev.type, ev.at, ev.date, ev.l.id, ev.l.name, lat, lng, rnd(5, 30), Math.round(Math.random() * 40), prev, hash]);
      prev = hash;
    }
    await c.query('INSERT INTO nsr_counters(company_id, last_nsr, last_hash) VALUES ($1,$2,$3)', [co.id, nsr, prev]);
    // algumas tentativas bloqueadas para o painel de segurança
    for (let i = 0; i < 6; i++) {
      const e = emps[rnd(1, 8)];
      await c.query(`INSERT INTO punch_attempts(company_id, employee_id, reason_code, message, lat, lng, accuracy_m, distance_m, location_id, created_at, suspicious, details)
        VALUES ($1,$2,'OUT_OF_AREA','Registro não autorizado. Você está fora da área permitida para marcação de ponto.',$3,$4,15,$5,$6, now() - ($7 || ' days')::interval, $8, $9)`,
      [co.id, e.id, -23.55 + Math.random() * 0.03, -46.64 - Math.random() * 0.03, rnd(400, 3500), loc.matriz.id, rnd(1, 20), i === 0, JSON.stringify(i === 0 ? { suspicious: ['Precisão irrealista (1 m)'] } : {})]);
    }
    log('Empresa demo criada: Construtora Horizonte Ltda');
    log('  RH (admin da empresa): rh@horizonte.com.br / Senha@123');
    log('  Gestora:               gestora@horizonte.com.br / Senha@123');
    log('  Funcionário:           funcionario@horizonte.com.br / Senha@123');
    log('  Terminal (quiosque):   terminal@horizonte.com.br / Senha@123');
    return co;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await seed({ demo: process.argv.includes('--demo') });
  await pool.end();
}

export { weekdayOf };
