import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Upload, Download, Search, ScanFace, Pencil, History, KeyRound, QrCode, Printer, RefreshCw, Copy, Trash2 } from 'lucide-react';
import { api, download, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Badge, Empty, Tabs } from '../components/ui.jsx';
import FaceEnroll from '../components/FaceEnroll.jsx';
import { fmtDate, fmtDateTime, maskCpf, hhmm, PUNCH_LABELS, STATUS_LABELS } from '../lib/format.js';

export default function Employees() {
  const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('true');
  const { data, loading, error, reload } = useLoad(() => api(`/employees${qs({ search, active })}`), [search, active]);
  const [edit, setEdit] = useState(null);
  const [face, setFace] = useState(null);
  const [hist, setHist] = useState(null);
  const [imp, setImp] = useState(false);
  const [invite, setInvite] = useState(false);
  return (
    <>
      <PageHead title="Funcionários" subtitle={`${data?.length ?? '…'} funcionário(s)`}>
        {isAdmin && <>
          <button className="btn" onClick={() => setInvite(true)}><QrCode /> QR Code de cadastro</button>
          <button className="btn" onClick={() => setImp(true)}><Upload /> Importar planilha</button>
          <button className="btn btn-primary" onClick={() => setEdit({})}><Plus /> Novo funcionário</button>
        </>}
      </PageHead>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="row" style={{ flex: 1, minWidth: 220, position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 32 }} placeholder="Buscar por nome, matrícula ou CPF" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="seg">{[['true', 'Ativos'], ['false', 'Inativos'], ['', 'Todos']].map(([k, l]) => <button key={k} className={active === k ? 'on' : ''} onClick={() => setActive(k)}>{l}</button>)}</div>
      </div>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : (
        <div className="card table-wrap">
          {!data.length ? <Empty>Nenhum funcionário.</Empty> : (
            <table className="table">
              <thead><tr><th>Funcionário</th><th>Matrícula</th><th>Cargo / Departamento</th><th>Filial</th><th>Escala</th><th>Biometria</th><th>Status</th><th /></tr></thead>
              <tbody>{data.map((e) => (
                <tr key={e.id}>
                  <td><b>{e.full_name}</b><div className="subtle">{maskCpf(e.cpf) || e.cpf}{e.manager ? ` · Gestor: ${e.manager}` : ''}</div></td>
                  <td className="mono">{e.registration}</td>
                  <td>{e.position || '—'}<div className="subtle">{e.department || '—'}</div></td>
                  <td>{e.branch || '—'}</td>
                  <td>{e.schedule ? e.schedule : <Badge tone="b-warn">Sem escala</Badge>}</td>
                  <td>{e.face_enrolled_at ? <Badge tone="b-good">Cadastrada</Badge> : <Badge tone="b-warn">Pendente</Badge>}</td>
                  <td>{e.active ? <Badge tone="b-good">Ativo</Badge> : <Badge>Inativo</Badge>}</td>
                  <td className="actions">
                    <button className="btn btn-sm btn-ghost" title="Histórico" onClick={() => setHist(e)}><History /></button>
                    <Link className="btn btn-sm btn-ghost" to={`/espelho?employee_id=${e.id}`}>Espelho</Link>
                    {isAdmin && <>
                      <button className="btn btn-sm btn-ghost" title="Cadastro facial" onClick={() => setFace(e)}><ScanFace /></button>
                      <button className="btn btn-sm btn-ghost" title="Editar" onClick={() => setEdit(e)}><Pencil /></button></>}
                  </td>
                </tr>))}</tbody>
            </table>)}
        </div>
      )}
      {edit && <EmployeeForm emp={edit} onClose={() => setEdit(null)} onDone={reload} />}
      {face && <Modal title={`Cadastro facial — ${face.full_name}`} wide onClose={() => { setFace(null); reload(); }}>
        <FaceEnroll employeeId={face.id} onDone={reload} />
        {face.face_enrolled_at && <div style={{ marginTop: 12 }}><RemoveBiometric emp={face} onDone={() => { setFace(null); reload(); }} /></div>}
      </Modal>}
      {hist && <HistoryModal emp={hist} onClose={() => setHist(null)} />}
      {invite && <InviteModal onClose={() => { setInvite(false); reload(); }} />}
      {imp && <ImportModal onClose={() => setImp(false)} onDone={reload} />}
    </>
  );
}

function RemoveBiometric({ emp, onDone }) {
  const [run, busy] = useAction();
  return <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => confirm('Excluir definitivamente os dados biométricos deste funcionário (revogação LGPD)?') &&
    run(() => api('/face/consent/revoke', { method: 'POST', body: { employee_id: emp.id } }), 'Dados biométricos excluídos.').then(onDone)}>Excluir biometria e revogar consentimento</button>;
}

function EmployeeForm({ emp, onClose, onDone }) {
  const isNew = !emp.id;
  const [f, setF] = useState({
    full_name: emp.full_name || '', cpf: maskCpf(emp.cpf || ''), registration: emp.registration || '', email: emp.email || '', phone: emp.phone || '',
    position: emp.position || '', department_id: emp.department_id || '', branch_id: emp.branch_id || '', admission_date: emp.admission_date || '',
    schedule_id: emp.schedule_id || '', manager_id: emp.manager_id || '', active: emp.active ?? true, hour_bank_initial_min: emp.hour_bank_initial_min || 0,
    location_ids: emp.location_ids || [], create_user: isNew, user_role: 'employee',
  });
  const [opts, setOpts] = useState(null);
  const [creds, setCreds] = useState(null);
  const [run, busy] = useAction();
  useEffect(() => {
    Promise.all([api('/org/departments'), api('/org/branches'), api('/org/schedules'), api('/employees?active=true'), api('/locations')])
      .then(([departments, branches, schedules, employees, locations]) => setOpts({ departments, branches, schedules, employees, locations }));
  }, []);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const remove = async () => {
    if (!confirm(`Excluir ${emp.full_name}? Esta ação não pode ser desfeita.`)) return;
    try {
      await run(async () => {
        try { return await api(`/employees/${emp.id}`, { method: 'DELETE' }); } catch (e) { if (e.code === 'HAS_PUNCHES') return e; throw e; }
      }).then(async (r) => {
        if (r?.code === 'HAS_PUNCHES') {
          if (!emp.active) { alert(r.message + '\n\nEste funcionário já está desligado.'); return; }
          if (confirm(`${r.message}\n\nDesligar ${emp.full_name} agora?`)) {
            await run(() => api(`/employees/${emp.id}`, { method: 'PUT', body: { active: false } }), 'Funcionário desligado.');
            onDone(); onClose();
          }
          return;
        }
        onDone(); onClose();
      });
    } catch { /* erro já exibido */ }
  };
  const save = () => {
    const body = { ...f, cpf: f.cpf.replace(/\D/g, ''), hour_bank_initial_min: Number(f.hour_bank_initial_min) || 0 };
    for (const k of ['department_id', 'branch_id', 'schedule_id', 'manager_id', 'admission_date', 'email', 'phone', 'position']) if (!body[k]) body[k] = null;
    if (!isNew) { delete body.create_user; delete body.user_role; }
    run(() => api(isNew ? '/employees' : `/employees/${emp.id}`, { method: isNew ? 'POST' : 'PUT', body }), isNew ? 'Funcionário cadastrado.' : 'Funcionário atualizado.')
      .then((r) => { onDone(); if (r?.credentials) setCreds(r.credentials); else onClose(); });
  };
  if (creds) {
    return <Modal title="Acesso criado" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Concluir</button>}>
      <Alert tone="good" title="Usuário criado">Entregue as credenciais ao funcionário de forma segura. A senha temporária deverá ser trocada no primeiro acesso.</Alert>
      <dl className="kv" style={{ marginTop: 12 }}><dt>E-mail</dt><dd>{creds.email}</dd><dt>Senha temporária</dt><dd className="mono">{creds.temp_password}</dd></dl>
    </Modal>;
  }
  return (
    <Modal title={isNew ? 'Novo funcionário' : `Editar — ${emp.full_name}`} wide onClose={onClose} footer={<>{!isNew && <button className="btn btn-danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={remove}><Trash2 /> Excluir</button>}<button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy} onClick={save}>Salvar</button></>}>
      {!opts ? <Loading /> : (
        <div className="form-grid">
          <Field label="Nome completo *" className="full"><input className="input" value={f.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
          <Field label="CPF *"><input className="input" value={f.cpf} onChange={(e) => set('cpf', maskCpf(e.target.value))} inputMode="numeric" /></Field>
          <Field label="Matrícula *"><input className="input" value={f.registration} onChange={(e) => set('registration', e.target.value)} /></Field>
          <Field label="E-mail"><input className="input" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Telefone"><input className="input" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="Cargo"><input className="input" value={f.position} onChange={(e) => set('position', e.target.value)} /></Field>
          <Field label="Data de admissão"><input type="date" className="input" value={f.admission_date} onChange={(e) => set('admission_date', e.target.value)} /></Field>
          <Field label="Departamento"><select className="input" value={f.department_id} onChange={(e) => set('department_id', e.target.value)}><option value="">—</option>{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <Field label="Filial"><select className="input" value={f.branch_id} onChange={(e) => set('branch_id', e.target.value)}><option value="">—</option>{opts.branches.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <Field label="Horário / escala" hint="Sem escala, o funcionário não consegue registrar ponto."><select className="input" value={f.schedule_id} onChange={(e) => set('schedule_id', e.target.value)}><option value="">— sem escala —</option>{opts.schedules.filter((s) => s.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <Field label="Gestor responsável"><select className="input" value={f.manager_id} onChange={(e) => set('manager_id', e.target.value)}><option value="">—</option>{opts.employees.filter((x) => x.id !== emp.id).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></Field>
          <Field label="Saldo inicial do banco de horas (min)"><input type="number" className="input" value={f.hour_bank_initial_min} onChange={(e) => set('hour_bank_initial_min', e.target.value)} /></Field>
          <Field label="Status"><select className="input" value={String(f.active)} onChange={(e) => set('active', e.target.value === 'true')}><option value="true">Ativo</option><option value="false">Inativo</option></select></Field>
          <div className="full stack">
            <b>Locais autorizados específicos</b>
            <span className="subtle">Além destes, valem os locais marcados como "todos os funcionários" e os vinculados ao departamento.</span>
            <div className="row">{opts.locations.map((l) => (
              <label key={l.id} className="check"><input type="checkbox" checked={f.location_ids.includes(l.id)} disabled={l.applies_to_all}
                onChange={(e) => set('location_ids', e.target.checked ? [...f.location_ids, l.id] : f.location_ids.filter((x) => x !== l.id))} />{l.name}{l.applies_to_all ? ' (todos)' : ''}</label>))}</div>
          </div>
          {isNew && <div className="full row">
            <label className="check"><input type="checkbox" checked={f.create_user} onChange={(e) => set('create_user', e.target.checked)} />Criar acesso ao sistema (requer e-mail)</label>
            {f.create_user && <select className="input" style={{ maxWidth: 220 }} value={f.user_role} onChange={(e) => set('user_role', e.target.value)}>
              <option value="employee">Perfil: Funcionário</option><option value="manager">Perfil: Gestor</option><option value="company_admin">Perfil: Administrador</option></select>}
          </div>}
        </div>
      )}
    </Modal>
  );
}

function ImportModal({ onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [res, setRes] = useState(null);
  const [run, busy] = useAction();
  const go = () => { const fd = new FormData(); fd.append('file', file); run(() => api('/employees/import', { method: 'POST', form: fd })).then((r) => { setRes(r); onDone(); }); };
  return (
    <Modal title="Importar funcionários (Excel)" wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Fechar</button>{!res && <button className="btn btn-primary" disabled={!file || busy} onClick={go}>Importar</button>}</>}>
      {!res ? <div className="stack">
        <p>Use o modelo com as colunas: <span className="mono">nome, cpf, matricula, email, telefone, cargo, departamento, filial, admissao (AAAA-MM-DD), escala, criar_usuario (sim/não)</span>. Departamentos e filiais inexistentes são criados automaticamente.</p>
        <div><button className="btn" onClick={() => download('/employees/import/template', 'modelo-funcionarios.xlsx')}><Download /> Baixar modelo</button></div>
        <Field label="Planilha .xlsx"><input type="file" accept=".xlsx" className="input" style={{ paddingTop: 6 }} onChange={(e) => setFile(e.target.files[0])} /></Field>
      </div> : <div className="stack">
        <Alert tone={res.failed ? 'warn' : 'good'}>{res.imported} importado(s), {res.failed} com erro.</Alert>
        <div className="table-wrap"><table className="table"><thead><tr><th>Linha</th><th>Resultado</th><th>Acesso</th></tr></thead>
          <tbody>{res.results.map((r) => <tr key={r.row}><td>{r.row}</td><td>{r.ok ? <Badge tone="b-good">{r.name}</Badge> : <span style={{ color: 'var(--bad)' }}>{r.error}</span>}</td>
            <td className="mono">{r.credentials ? `${r.credentials.email} / ${r.credentials.temp_password}` : '—'}</td></tr>)}</tbody></table></div>
        {res.results.some((r) => r.credentials) && <Alert tone="warn">Copie as senhas temporárias agora — elas não serão exibidas novamente.</Alert>}
      </div>}
    </Modal>
  );
}

function HistoryModal({ emp, onClose }) {
  const { data: h, loading, error } = useLoad(() => api(`/employees/${emp.id}/history`), [emp.id]);
  const [tab, setTab] = useState('punches');
  return (
    <Modal title={`Histórico — ${emp.full_name}`} wide onClose={onClose}>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading || !h ? <Loading /> : <>
        <div className="stats" style={{ marginBottom: 12 }}>
          <div className="card stat"><div className="stat-label">Banco de horas</div><div className="stat-value">{hhmm(h.hour_bank.balance_min)}</div></div>
          <div className="card stat"><div className="stat-label">Trabalhado (30 dias)</div><div className="stat-value">{hhmm(h.totals_30d.worked_min)}</div></div>
          <div className="card stat"><div className="stat-label">Faltas (30 dias)</div><div className="stat-value">{h.totals_30d.absences}</div></div>
          <div className="card stat"><div className="stat-label">Atrasos (30 dias)</div><div className="stat-value">{h.totals_30d.late_days}</div></div>
        </div>
        <Tabs value={tab} onChange={setTab} tabs={[['punches', 'Registros'], ['attempts', 'Tentativas bloqueadas'], ['requests', 'Solicitações'], ['docs', 'Documentos'], ['consents', 'Consentimentos'], ...(h.audit.length ? [['audit', 'Alterações']] : [])]} />
        <div className="table-wrap" style={{ maxHeight: 360 }}>
          {tab === 'punches' && <table className="table"><tbody>{h.punches.map((p) => <tr key={p.id}><td className="nowrap">{fmtDateTime(p.punched_at)}</td><td>{PUNCH_LABELS[p.type]}</td><td>{p.location_name}</td><td className="mono subtle">{p.protocol}</td>
            <td>{p.annulled && <Badge tone="b-bad">Desconsiderado</Badge>}{p.source === 'adjustment' && <Badge tone="b-info">Ajuste</Badge>}{p.suspicious && <Badge tone="b-warn">Suspeito</Badge>}</td></tr>)}</tbody></table>}
          {tab === 'attempts' && (h.attempts.length ? <table className="table"><tbody>{h.attempts.map((a) => <tr key={a.id}><td className="nowrap">{fmtDateTime(a.created_at)}</td><td>{a.message}</td><td>{a.distance_m ? `${Math.round(a.distance_m)} m` : ''}</td></tr>)}</tbody></table> : <Empty />)}
          {tab === 'requests' && (h.requests.length ? <table className="table"><tbody>{h.requests.map((r) => <tr key={r.id}><td>{fmtDate(r.work_date)}</td><td>{r.category}</td><td>{STATUS_LABELS[r.status]}</td></tr>)}</tbody></table> : <Empty />)}
          {tab === 'docs' && (h.documents.length ? <table className="table"><tbody>{h.documents.map((d) => <tr key={d.id}><td>{d.title}</td><td>{fmtDate(d.date_from)}</td><td>{STATUS_LABELS[d.status]}</td></tr>)}</tbody></table> : <Empty />)}
          {tab === 'consents' && (h.consents.length ? <table className="table"><tbody>{h.consents.map((c, i) => <tr key={i}><td>Termo v{c.term_version}</td><td>Aceito em {fmtDateTime(c.accepted_at)}</td><td>{c.revoked_at ? `Revogado em ${fmtDateTime(c.revoked_at)}` : 'Vigente'}</td></tr>)}</tbody></table> : <Empty>Sem consentimento biométrico.</Empty>)}
          {tab === 'audit' && <table className="table"><tbody>{h.audit.map((a) => <tr key={a.id}><td className="nowrap">{fmtDateTime(a.created_at)}</td><td>{a.action}</td><td>{a.user_name}</td></tr>)}</tbody></table>}
        </div>
      </>}
    </Modal>
  );
}

export { KeyRound };

/** QR Code de autocadastro: o funcionário lê, informa nome, CPF, e-mail e senha, e já entra. */
function InviteModal({ onClose }) {
  const [inv, setInv] = useState(null);
  const [opts, setOpts] = useState({ schedules: [], locations: [] });
  const [run, busy] = useAction();
  const origin = `?origin=${encodeURIComponent(window.location.origin)}`;
  useEffect(() => {
    api(`/admin/invite${origin}`).then(setInv);
    Promise.all([api('/org/schedules'), api('/locations')]).then(([schedules, locations]) => setOpts({ schedules, locations }));
  }, [origin]);
  const save = (patch, msg) => run(() => api(`/admin/invite${origin}`, { method: 'PUT', body: patch }), msg).then(setInv);
  if (!inv) return <Modal title="QR Code de cadastro" onClose={onClose}><Loading /></Modal>;
  const toggleLoc = (id) => save({ location_ids: inv.location_ids.includes(id) ? inv.location_ids.filter((x) => x !== id) : [...inv.location_ids, id] });
  const print = () => { const w = window.open(''); w.document.write(`<title>Cadastro de funcionários</title><div style="text-align:center;font-family:sans-serif;padding-top:40px"><h1>Cadastro de funcionários</h1><p style="font-size:20px">Aponte a câmera do celular para o QR Code,<br>preencha seus dados e crie sua senha.</p><img src="${inv.qr}" width="440"></div>`); w.document.close(); w.print(); };
  return (
    <Modal title="QR Code de cadastro" wide onClose={onClose} footer={<>
      <button className="btn" disabled={busy} onClick={() => confirm('Gerar um novo QR Code? O QR antigo (impresso ou enviado) deixa de funcionar.') && run(() => api(`/admin/invite/rotate${origin}`, { method: 'POST' }), 'Novo QR Code gerado.').then(setInv)}><RefreshCw /> Gerar novo</button>
      <button className="btn btn-primary" onClick={print} disabled={!inv.active}><Printer /> Imprimir</button></>}>
      <div className="invite-qr">
        <img src={inv.qr} alt="QR Code de cadastro" style={{ opacity: inv.active ? 1 : 0.25 }} />
        <div className="stack">
          <p className="muted" style={{ margin: 0 }}>O funcionário lê este QR Code com o celular, informa <b>nome, CPF, e-mail e senha</b> e já entra no sistema para cadastrar o rosto. Você recebe um aviso a cada novo cadastro.</p>
          <label className="check"><input type="checkbox" checked={inv.active} disabled={busy} onChange={(e) => save({ active: e.target.checked }, e.target.checked ? 'Cadastro por QR ativado.' : 'Cadastro por QR desativado.')} /> Cadastro por QR Code ativo</label>
          <div className="row" style={{ flexWrap: 'nowrap' }}><input className="input mono" style={{ flex: 1, minWidth: 0 }} readOnly value={inv.url} onFocus={(e) => e.target.select()} /><button className="btn btn-icon" title="Copiar link" onClick={() => navigator.clipboard?.writeText(inv.url)}><Copy /></button></div>
          <Field label="Escala aplicada automaticamente" hint="Sem escala, o funcionário só bate ponto depois que você definir uma.">
            <select className="input" value={inv.schedule_id || ''} disabled={busy} onChange={(e) => save({ schedule_id: e.target.value || null }, 'Escala salva.')}>
              <option value="">— definir depois —</option>
              {opts.schedules.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Locais liberados automaticamente">
            <div className="stack" style={{ gap: 4 }}>
              {opts.locations.length ? opts.locations.filter((l) => l.active).map((l) => <label key={l.id} className="check"><input type="checkbox" disabled={busy} checked={inv.location_ids.includes(l.id)} onChange={() => toggleLoc(l.id)} /> {l.name}</label>)
                : <span className="subtle">Nenhum local cadastrado.</span>}
            </div>
          </Field>
          <p className="subtle" style={{ margin: 0 }}>{inv.signups} cadastro(s) feitos por este QR. Se o QR vazar, clique em <b>Gerar novo</b>.</p>
        </div>
      </div>
    </Modal>
  );
}
