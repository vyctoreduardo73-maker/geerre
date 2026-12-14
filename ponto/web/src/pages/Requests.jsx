import { useState } from 'react';
import { Plus, Check, X, MessageSquare, Paperclip, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Badge, Empty, Tabs } from '../components/ui.jsx';
import { CATEGORY_LABELS, STATUS_LABELS, STATUS_TONE, PUNCH_LABELS, fmtDate, fmtDateTime, today } from '../lib/format.js';

export default function Requests() {
  const { me, isStaff } = useAuth();
  const hasEmp = !!me.user.employee_id;
  const [tab, setTab] = useState(isStaff ? 'team' : 'mine');
  const [status, setStatus] = useState(isStaff ? 'pending' : '');
  const { data, loading, error, reload } = useLoad(() => api(`/requests?${tab === 'mine' ? 'mine=true&' : ''}${status ? `status=${status}` : ''}`), [tab, status]);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(null);
  const tabs = [...(isStaff ? [['team', 'Equipe (análise)']] : []), ...(hasEmp ? [['mine', 'Minhas solicitações']] : [])];
  const items = (data || []).filter((r) => tab === 'mine' || r.employee_id !== me.user.employee_id);

  return (
    <>
      <PageHead title="Solicitações de ajuste" subtitle="Correções de ponto passam por aprovação e ficam registradas em auditoria. O registro original é sempre preservado.">
        {hasEmp && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus /> Nova solicitação</button>}
      </PageHead>
      {tabs.length > 1 && <Tabs tabs={tabs} value={tab} onChange={setTab} />}
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="seg">{[['', 'Todas'], ['pending', 'Pendentes'], ['info_requested', 'Aguardando info'], ['approved', 'Aprovadas'], ['rejected', 'Reprovadas']].map(([k, l]) =>
          <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
      </div>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : (
        <div className="card table-wrap">
          {items.length === 0 ? <Empty>Nenhuma solicitação.</Empty> : (
            <table className="table">
              <thead><tr>{tab === 'team' && <th>Funcionário</th>}<th>Data</th><th>Motivo</th><th>Alterações</th><th>Status</th><th>Enviada</th><th /></tr></thead>
              <tbody>{items.map((r) => (
                <tr key={r.id}>
                  {tab === 'team' && <td><b>{r.full_name}</b><div className="subtle">{r.registration}</div></td>}
                  <td className="nowrap">{fmtDate(r.work_date)}</td>
                  <td>{CATEGORY_LABELS[r.category]}</td>
                  <td>{r.add_punches.map((p) => <div key={p.type + p.time} className="subtle">+ {PUNCH_LABELS[p.type]} {p.time}</div>)}{r.annul_punch_ids.length > 0 && <div className="subtle">− {r.annul_punch_ids.length} registro(s) desconsiderado(s)</div>}</td>
                  <td><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABELS[r.status]}</Badge></td>
                  <td className="nowrap subtle">{fmtDateTime(r.created_at)}</td>
                  <td className="actions"><button className="btn btn-sm" onClick={() => setOpen(r)}>Detalhes</button></td>
                </tr>))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {creating && <NewRequest onClose={() => setCreating(false)} onDone={reload} />}
      {open && <RequestDetail r={open} canReview={tab === 'team' && isStaff} onClose={() => setOpen(null)} onDone={() => { reload(); setOpen(null); }} />}
    </>
  );
}

function NewRequest({ onClose, onDone }) {
  const [f, setF] = useState({ work_date: today(), category: 'missing_entry', reason: '', add_punches: [{ type: 'entry', time: '08:00' }], annul_punch_ids: [] });
  const [file, setFile] = useState(null);
  const { data: dayPunches } = useLoad(() => api(`/punch/mine/list?from=${f.work_date}&to=${f.work_date}`), [f.work_date]);
  const [run, busy] = useAction();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = () => run(async () => {
    const r = await api('/requests', { method: 'POST', body: f });
    if (file) {
      const fd = new FormData();
      fd.append('file', file); fd.append('kind', 'adjustment'); fd.append('title', `Comprovante — ajuste ${fmtDate(f.work_date)}`); fd.append('request_id', r.id);
      fd.append('date_from', f.work_date);
      await api('/requests/documents', { method: 'POST', form: fd });
    }
  }, 'Solicitação enviada para aprovação.').then(() => { onDone(); onClose(); });
  return (
    <Modal title="Nova solicitação de ajuste" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy} onClick={save}>Enviar solicitação</button></>}>
      <div className="form-grid">
        <Field label="Data"><input type="date" className="input" max={today()} value={f.work_date} onChange={(e) => set('work_date', e.target.value)} /></Field>
        <Field label="Motivo"><select className="input" value={f.category} onChange={(e) => set('category', e.target.value)}>{Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <div className="full stack">
          <b>Horários a incluir</b>
          {f.add_punches.map((p, i) => (
            <div key={i} className="row">
              <select className="input" style={{ maxWidth: 240 }} value={p.type} onChange={(e) => set('add_punches', f.add_punches.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}>{Object.entries(PUNCH_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input type="time" className="input" style={{ maxWidth: 140 }} value={p.time} onChange={(e) => set('add_punches', f.add_punches.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} />
              <label className="check"><input type="checkbox" checked={!!p.next_day} onChange={(e) => set('add_punches', f.add_punches.map((x, j) => (j === i ? { ...x, next_day: e.target.checked } : x)))} />dia seguinte</label>
              <button className="btn btn-ghost btn-icon" aria-label="Remover" onClick={() => set('add_punches', f.add_punches.filter((_, j) => j !== i))}><Trash2 /></button>
            </div>
          ))}
          <div><button className="btn btn-sm" onClick={() => set('add_punches', [...f.add_punches, { type: 'exit', time: '17:00' }])}><Plus /> Adicionar horário</button></div>
        </div>
        {dayPunches?.length > 0 && <div className="full stack">
          <b>Registros do dia (marque para desconsiderar)</b>
          {dayPunches.filter((p) => !p.annulled).map((p) => (
            <label key={p.id} className="check"><input type="checkbox" checked={f.annul_punch_ids.includes(p.id)} onChange={(e) => set('annul_punch_ids', e.target.checked ? [...f.annul_punch_ids, p.id] : f.annul_punch_ids.filter((x) => x !== p.id))} />
              {PUNCH_LABELS[p.type]} às {new Date(p.punched_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} <span className="subtle">({p.protocol})</span></label>
          ))}
        </div>}
        <Field label="Justificativa" className="full"><textarea className="input" value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder="Descreva o que aconteceu (mín. 10 caracteres)" /></Field>
        <Field label="Anexo (opcional)" hint="PDF, JPG ou PNG até 8 MB" className="full"><input type="file" className="input" style={{ paddingTop: 6 }} accept=".pdf,image/*" onChange={(e) => setFile(e.target.files[0])} /></Field>
      </div>
    </Modal>
  );
}

function RequestDetail({ r, canReview, onClose, onDone }) {
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [run, busy] = useAction();
  const review = (decision) => run(() => api(`/requests/${r.id}/review`, { method: 'POST', body: { decision, note: note || undefined } }),
    { approve: 'Solicitação aprovada.', reject: 'Solicitação reprovada.', request_info: 'Informações solicitadas.' }[decision]).then(onDone);
  const open = ['pending', 'info_requested'].includes(r.status);
  return (
    <Modal title="Solicitação de ajuste" onClose={onClose} wide footer={canReview && open ? <>
      <button className="btn" disabled={busy} onClick={() => review('request_info')}><MessageSquare /> Solicitar informações</button>
      <button className="btn btn-danger" disabled={busy} onClick={() => review('reject')}><X /> Reprovar</button>
      <button className="btn btn-primary" disabled={busy} onClick={() => review('approve')}><Check /> Aprovar</button>
    </> : !canReview && open ? <button className="btn" onClick={() => run(() => api(`/requests/${r.id}/cancel`, { method: 'POST' }), 'Solicitação cancelada.').then(onDone)}>Cancelar solicitação</button> : null}>
      <div className="stack">
        <dl className="kv">
          <dt>Funcionário</dt><dd>{r.full_name}</dd><dt>Data</dt><dd>{fmtDate(r.work_date)}</dd><dt>Motivo</dt><dd>{CATEGORY_LABELS[r.category]}</dd>
          <dt>Status</dt><dd><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABELS[r.status]}</Badge>{r.reviewer_name && <span className="subtle"> por {r.reviewer_name}</span>}</dd>
          <dt>Incluir</dt><dd>{r.add_punches.map((p) => `${PUNCH_LABELS[p.type]} ${p.time}${p.next_day ? ' (dia seguinte)' : ''}`).join(', ') || '—'}</dd>
          <dt>Desconsiderar</dt><dd>{r.annul_punch_ids.length ? `${r.annul_punch_ids.length} registro(s)` : '—'}</dd>
        </dl>
        <div className="card card-pad" style={{ boxShadow: 'none', background: 'var(--surface-2)' }}>{r.reason}</div>
        {r.attachments.length > 0 && <div className="row">{r.attachments.map((a) => <a key={a.id} className="btn btn-sm" href="#" onClick={async (e) => { e.preventDefault(); const { blobUrl } = await import('../lib/api.js'); window.open(await blobUrl(`/requests/documents/${a.id}/file`)); }}><Paperclip /> {a.title}</a>)}</div>}
        {r.messages.length > 0 && <div className="stack"><b>Mensagens</b>{r.messages.map((m, i) => <div key={i} className="subtle"><b>{m.user}</b> ({fmtDateTime(m.at)}): {m.message}</div>)}</div>}
        {canReview && open && <Field label="Observação para o funcionário (obrigatória para reprovar/solicitar informações)"><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {!canReview && r.status === 'info_requested' && <div className="row"><input className="input" style={{ flex: 1 }} placeholder="Responder ao gestor…" value={msg} onChange={(e) => setMsg(e.target.value)} />
          <button className="btn btn-primary" disabled={!msg || busy} onClick={() => run(() => api(`/requests/${r.id}/message`, { method: 'POST', body: { message: msg } }), 'Resposta enviada.').then(onDone)}>Enviar</button></div>}
      </div>
    </Modal>
  );
}
