import { useState } from 'react';
import { Upload, Eye, Check, X } from 'lucide-react';
import { api, blobUrl } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Badge, Empty, Tabs } from '../components/ui.jsx';
import { DOC_KINDS, STATUS_LABELS, STATUS_TONE, fmtDate, fmtDateTime } from '../lib/format.js';

export default function Documents() {
  const { me, isStaff } = useAuth();
  const [tab, setTab] = useState(isStaff ? 'team' : 'mine');
  const { data, loading, error, reload } = useLoad(() => api(`/requests/documents/list${tab === 'mine' ? '?mine=true' : ''}`), [tab]);
  const [upload, setUpload] = useState(false);
  const [run] = useAction();
  const items = (data || []).filter((d) => tab === 'mine' || d.employee_id !== me.user.employee_id);
  const review = (id, decision) => {
    const note = decision === 'reject' ? prompt('Motivo da reprovação:') : undefined;
    if (decision === 'reject' && !note) return;
    run(() => api(`/requests/documents/${id}/review`, { method: 'POST', body: { decision, note } }), decision === 'approve' ? 'Documento aprovado — período abonado.' : 'Documento reprovado.').then(reload);
  };
  return (
    <>
      <PageHead title="Documentos e atestados" subtitle="Atestados aprovados abonam faltas e débitos no período informado. Arquivos são armazenados criptografados.">
        {me.user.employee_id && <button className="btn btn-primary" onClick={() => setUpload(true)}><Upload /> Enviar documento</button>}
      </PageHead>
      {isStaff && me.user.employee_id && <Tabs tabs={[['team', 'Equipe'], ['mine', 'Meus documentos']]} value={tab} onChange={setTab} />}
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : (
        <div className="card table-wrap">
          {!items.length ? <Empty>Nenhum documento.</Empty> : (
            <table className="table"><thead><tr>{tab === 'team' && <th>Funcionário</th>}<th>Tipo</th><th>Título</th><th>Período</th><th>Status</th><th>Enviado</th><th /></tr></thead>
              <tbody>{items.map((d) => (
                <tr key={d.id}>
                  {tab === 'team' && <td><b>{d.full_name}</b></td>}
                  <td>{DOC_KINDS[d.kind]}</td><td>{d.title}{d.review_note && <div className="subtle">{d.review_note}</div>}</td>
                  <td className="nowrap">{d.date_from ? `${fmtDate(d.date_from)}${d.date_to && d.date_to !== d.date_from ? ` a ${fmtDate(d.date_to)}` : ''}` : '—'}</td>
                  <td><Badge tone={STATUS_TONE[d.status]}>{STATUS_LABELS[d.status]}</Badge></td>
                  <td className="subtle nowrap">{fmtDateTime(d.created_at)}</td>
                  <td className="actions">
                    <button className="btn btn-sm btn-ghost" onClick={async () => window.open(await blobUrl(`/requests/documents/${d.id}/file`))}><Eye /> Ver</button>
                    {tab === 'team' && d.status === 'pending' && <>
                      <button className="btn btn-sm" onClick={() => review(d.id, 'approve')}><Check /> Aprovar</button>
                      <button className="btn btn-sm" onClick={() => review(d.id, 'reject')}><X /> Reprovar</button></>}
                  </td>
                </tr>))}</tbody></table>)}
        </div>
      )}
      {upload && <UploadModal onClose={() => setUpload(false)} onDone={reload} />}
    </>
  );
}

function UploadModal({ onClose, onDone }) {
  const [f, setF] = useState({ kind: 'medical', title: 'Atestado médico', date_from: '', date_to: '', description: '' });
  const [file, setFile] = useState(null);
  const [run, busy] = useAction();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = () => run(() => {
    const fd = new FormData();
    Object.entries(f).forEach(([k, v]) => v && fd.append(k, v));
    if (file) fd.append('file', file);
    return api('/requests/documents', { method: 'POST', form: fd });
  }, 'Documento enviado para análise.').then(() => { onDone(); onClose(); });
  return (
    <Modal title="Enviar documento" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy || !file} onClick={save}>Enviar</button></>}>
      <div className="form-grid">
        <Field label="Tipo"><select className="input" value={f.kind} onChange={(e) => set('kind', e.target.value)}>{Object.entries(DOC_KINDS).filter(([k]) => k !== 'adjustment').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Título"><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="De"><input type="date" className="input" value={f.date_from} onChange={(e) => set('date_from', e.target.value)} /></Field>
        <Field label="Até"><input type="date" className="input" value={f.date_to} onChange={(e) => set('date_to', e.target.value)} /></Field>
        <Field label="Observações" className="full"><textarea className="input" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <Field label="Arquivo" hint="PDF, JPG ou PNG até 8 MB" className="full"><input type="file" className="input" style={{ paddingTop: 6 }} accept=".pdf,image/*" onChange={(e) => setFile(e.target.files[0])} /></Field>
      </div>
    </Modal>
  );
}
