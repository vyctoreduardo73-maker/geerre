import { useState } from 'react';
import { Plus, LogIn, Power } from 'lucide-react';
import { api, setCompanyContext } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Badge, Empty } from '../components/ui.jsx';
import { maskCnpj, fmtDate } from '../lib/format.js';

export default function Companies() {
  const { refresh } = useAuth();
  const { data, loading, error, reload } = useLoad(() => api('/admin/companies'));
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const [run] = useAction();
  const enter = async (id) => { setCompanyContext(id); await refresh(); location.assign('/dashboard'); };
  return (
    <>
      <PageHead title="Empresas" subtitle="Plataforma multiempresa: os dados de cada empresa são isolados.">
        <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus /> Nova empresa</button>
      </PageHead>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : <div className="card table-wrap">{!data.length ? <Empty /> :
        <table className="table"><thead><tr><th>Empresa</th><th>CNPJ</th><th>Funcionários</th><th>Locais</th><th>Criada</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map((c) => <tr key={c.id}><td><b>{c.name}</b><div className="subtle">{c.email}</div></td><td className="mono">{maskCnpj(c.cnpj)}</td><td>{c.employees}</td><td>{c.locations}</td>
            <td>{fmtDate(c.created_at)}</td><td>{c.active ? <Badge tone="b-good">Ativa</Badge> : <Badge tone="b-bad">Inativa</Badge>}</td>
            <td className="actions"><button className="btn btn-sm" onClick={() => enter(c.id)}><LogIn /> Acessar</button>
              <button className="btn btn-sm btn-ghost" title={c.active ? 'Desativar' : 'Ativar'} onClick={() => confirm(`${c.active ? 'Desativar' : 'Ativar'} ${c.name}?`) && run(() => api(`/admin/companies/${c.id}`, { method: 'PUT', body: { active: !c.active } }), 'Empresa atualizada.').then(reload)}><Power /></button></td></tr>)}</tbody></table>}</div>}
      {creating && <CompanyForm onClose={() => setCreating(false)} onDone={(r) => { reload(); setCreated(r); }} />}
      {created && <Modal title="Empresa criada" onClose={() => setCreated(null)} footer={<button className="btn btn-primary" onClick={() => setCreated(null)}>Concluir</button>}>
        <Alert tone="good">A empresa {created.company.name} foi criada com uma escala comercial padrão.</Alert>
        {created.temp_password && <dl className="kv" style={{ marginTop: 12 }}><dt>Senha temporária do administrador</dt><dd className="mono">{created.temp_password}</dd></dl>}
      </Modal>}
    </>
  );
}

function CompanyForm({ onClose, onDone }) {
  const [f, setF] = useState({ name: '', cnpj: '', email: '', phone: '', address: '', admin_name: '', admin_email: '' });
  const [run, busy] = useAction();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal title="Nova empresa" wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button>
      <button className="btn btn-primary" disabled={busy} onClick={() => run(() => api('/admin/companies', { method: 'POST', body: { ...f, cnpj: f.cnpj.replace(/\D/g, ''), email: f.email || null } }), 'Empresa criada.').then((r) => { onDone(r); onClose(); })}>Criar empresa</button></>}>
      <div className="form-grid">
        <Field label="Razão social"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="CNPJ"><input className="input" value={f.cnpj} onChange={(e) => set('cnpj', maskCnpj(e.target.value))} /></Field>
        <Field label="E-mail"><input className="input" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Telefone"><input className="input" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Endereço" className="full"><input className="input" value={f.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Nome do administrador"><input className="input" value={f.admin_name} onChange={(e) => set('admin_name', e.target.value)} /></Field>
        <Field label="E-mail do administrador"><input className="input" type="email" value={f.admin_email} onChange={(e) => set('admin_email', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
