import { useState } from 'react';
import { api, qs } from '../lib/api.js';
import { PageHead, useLoad, Loading, Alert, Tabs, Empty, Badge, Modal } from '../components/ui.jsx';
import { fmtDateTime } from '../lib/format.js';

export default function Audit() {
  const [tab, setTab] = useState('audit');
  const [search, setSearch] = useState('');
  const audit = useLoad(() => api(`/audit${qs({ search })}`), [search]);
  const access = useLoad(() => api('/access-logs'));
  const [detail, setDetail] = useState(null);
  return (
    <>
      <PageHead title="Auditoria" subtitle="Trilha imutável de alterações e registro de acessos. Nenhum registro pode ser editado ou excluído." />
      <Tabs value={tab} onChange={setTab} tabs={[['audit', 'Alterações'], ['access', 'Acessos']]} />
      {tab === 'audit' && <>
        <input className="input" style={{ maxWidth: 360, marginBottom: 12 }} placeholder="Buscar por ação, usuário ou ID" value={search} onChange={(e) => setSearch(e.target.value)} />
        {audit.error && <Alert tone="bad">{audit.error.message}</Alert>}
        {audit.loading && !audit.data ? <Loading /> : <div className="card table-wrap">{!audit.data?.length ? <Empty /> :
          <table className="table"><thead><tr><th>Quando</th><th>Usuário</th><th>Ação</th><th>Entidade</th><th>IP</th><th /></tr></thead>
            <tbody>{audit.data.map((a) => <tr key={a.id}><td className="nowrap">{fmtDateTime(a.created_at)}</td><td>{a.user_name || 'Sistema'}</td><td><Badge>{a.action}</Badge></td>
              <td>{a.entity} <span className="mono subtle">{a.entity_id?.slice(0, 8)}</span></td><td className="mono subtle">{a.ip}</td>
              <td className="actions">{(a.before || a.after) && <button className="btn btn-sm btn-ghost" onClick={() => setDetail(a)}>Ver dados</button>}</td></tr>)}</tbody></table>}</div>}
      </>}
      {tab === 'access' && (access.loading ? <Loading /> : <div className="card table-wrap">
        <table className="table"><thead><tr><th>Quando</th><th>Usuário</th><th>Evento</th><th>Resultado</th><th>IP</th><th>Navegador</th></tr></thead>
          <tbody>{access.data?.map((a) => <tr key={a.id}><td className="nowrap">{fmtDateTime(a.created_at)}</td><td>{a.name || a.email}</td><td>{a.event}</td>
            <td>{a.success ? <Badge tone="b-good">Sucesso</Badge> : <Badge tone="b-bad">Falha</Badge>}</td><td className="mono subtle">{a.ip}</td><td className="subtle" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.user_agent}</td></tr>)}</tbody></table></div>)}
      {detail && <Modal title={`${detail.action} — ${detail.entity}`} wide onClose={() => setDetail(null)}>
        <div className="grid g2">
          <div><b>Antes</b><pre className="mono" style={{ whiteSpace: 'pre-wrap', background: 'var(--surface-2)', padding: 10, borderRadius: 8, maxHeight: 400, overflow: 'auto' }}>{JSON.stringify(detail.before, null, 2) || '—'}</pre></div>
          <div><b>Depois</b><pre className="mono" style={{ whiteSpace: 'pre-wrap', background: 'var(--surface-2)', padding: 10, borderRadius: 8, maxHeight: 400, overflow: 'auto' }}>{JSON.stringify(detail.after, null, 2) || '—'}</pre></div>
        </div>
      </Modal>}
    </>
  );
}
