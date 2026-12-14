import { useEffect, useState } from 'react';
import { Plus, Pencil, KeyRound, ShieldOff } from 'lucide-react';
import { api } from '../lib/api.js';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Badge, Empty } from '../components/ui.jsx';
import { ROLE_LABELS, fmtDateTime } from '../lib/format.js';

export default function Users() {
  const { data, loading, error, reload } = useLoad(() => api('/admin/users'));
  const [edit, setEdit] = useState(null);
  const [secret, setSecret] = useState(null);
  const [run] = useAction();
  return (
    <>
      <PageHead title="Usuários e acessos" subtitle="Perfis: administrador da empresa, gestor, funcionário e terminal (quiosque).">
        <button className="btn btn-primary" onClick={() => setEdit({ role: 'employee' })}><Plus /> Novo usuário</button>
      </PageHead>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : <div className="card table-wrap">{!data.length ? <Empty /> :
        <table className="table"><thead><tr><th>Usuário</th><th>Perfil</th><th>Vínculo</th><th>2FA</th><th>Último acesso</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map((u) => <tr key={u.id}>
            <td><b>{u.name}</b><div className="subtle">{u.email}</div></td><td>{ROLE_LABELS[u.role]}</td>
            <td>{u.employee_name || u.kiosk_location || '—'}</td>
            <td>{u.totp_enabled ? <Badge tone="b-good">Ativo</Badge> : <Badge>—</Badge>}</td>
            <td className="subtle nowrap">{fmtDateTime(u.last_login_at)}</td>
            <td>{u.active ? (u.locked_until && new Date(u.locked_until) > new Date() ? <Badge tone="b-warn">Bloqueado</Badge> : <Badge tone="b-good">Ativo</Badge>) : <Badge>Inativo</Badge>}</td>
            <td className="actions">
              <button className="btn btn-sm btn-ghost" title="Redefinir senha" onClick={() => confirm(`Gerar nova senha temporária para ${u.name}?`) && run(() => api(`/admin/users/${u.id}/reset-password`, { method: 'POST' })).then((r) => setSecret({ email: u.email, pw: r.temp_password }))}><KeyRound /></button>
              {u.totp_enabled && <button className="btn btn-sm btn-ghost" title="Redefinir 2FA" onClick={() => confirm('Remover o 2FA deste usuário?') && run(() => api(`/admin/users/${u.id}/reset-2fa`, { method: 'POST' }), '2FA redefinido.').then(reload)}><ShieldOff /></button>}
              <button className="btn btn-sm btn-ghost" title="Editar" onClick={() => setEdit(u)}><Pencil /></button>
            </td></tr>)}</tbody></table>}</div>}
      {edit && <UserForm u={edit} onClose={() => setEdit(null)} onDone={(r) => { reload(); if (r?.temp_password) setSecret({ email: r.email, pw: r.temp_password }); }} />}
      {secret && <Modal title="Senha temporária" onClose={() => setSecret(null)} footer={<button className="btn btn-primary" onClick={() => setSecret(null)}>Concluir</button>}>
        <Alert tone="warn">Entregue ao usuário por canal seguro. Ela não será exibida novamente e deverá ser trocada no primeiro acesso.</Alert>
        <dl className="kv" style={{ marginTop: 12 }}><dt>E-mail</dt><dd>{secret.email}</dd><dt>Senha</dt><dd className="mono">{secret.pw}</dd></dl>
      </Modal>}
    </>
  );
}

function UserForm({ u, onClose, onDone }) {
  const isNew = !u.id;
  const [f, setF] = useState({ name: u.name || '', email: u.email || '', role: u.role, employee_id: u.employee_id || '', kiosk_location_id: u.kiosk_location_id || '', active: u.active ?? true });
  const [opts, setOpts] = useState({ employees: [], locations: [] });
  const [run, busy] = useAction();
  useEffect(() => { Promise.all([api('/employees?active=true'), api('/locations')]).then(([employees, locations]) => setOpts({ employees, locations })); }, []);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = () => run(() => api(isNew ? '/admin/users' : `/admin/users/${u.id}`, { method: isNew ? 'POST' : 'PUT',
    body: { ...f, employee_id: f.employee_id || null, kiosk_location_id: f.kiosk_location_id || null, ...(isNew ? { active: undefined } : {}) } }), 'Usuário salvo.').then((r) => { onDone(r); onClose(); });
  return (
    <Modal title={isNew ? 'Novo usuário' : `Editar — ${u.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy} onClick={save}>Salvar</button></>}>
      <div className="stack">
        <Field label="Nome"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="E-mail"><input className="input" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Perfil"><select className="input" value={f.role} onChange={(e) => set('role', e.target.value)}>{['company_admin', 'manager', 'employee', 'kiosk'].map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></Field>
        {f.role !== 'kiosk' && <Field label="Funcionário vinculado" hint="Obrigatório para gestor e funcionário."><select className="input" value={f.employee_id} onChange={(e) => set('employee_id', e.target.value)}><option value="">—</option>{opts.employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field>}
        {f.role === 'kiosk' && <Field label="Local do terminal" hint="O terminal identifica automaticamente o funcionário pelo rosto (1:N)."><select className="input" value={f.kiosk_location_id} onChange={(e) => set('kiosk_location_id', e.target.value)}><option value="">—</option>{opts.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
        {!isNew && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} />Usuário ativo</label>}
      </div>
    </Modal>
  );
}
