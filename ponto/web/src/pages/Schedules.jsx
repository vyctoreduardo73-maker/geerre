import { useState } from 'react';
import { Plus, Pencil, Eye } from 'lucide-react';
import { api } from '../lib/api.js';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Badge, Empty } from '../components/ui.jsx';
import { WEEKDAYS, fmtDate, hhmm } from '../lib/format.js';

const TYPES = { weekly: 'Semanal (seg-sex, seg-sáb, turnos)', '12x36': 'Escala 12x36', flexible: 'Horário flexível', custom: 'Escala personalizada (ciclo)' };
const blankShift = { start: '08:00', end: '17:00', break_start: '12:00', break_end: '13:00' };

function describe(s) {
  const c = s.config;
  if (s.type === 'weekly') return Object.entries(c.days || {}).filter(([, v]) => v).map(([d, v]) => `${WEEKDAYS[d]} ${v.start}-${v.end}`).join(' · ');
  if (s.type === '12x36') return `${c.start}-${c.end}, intervalo ${c.break_min} min, ciclo desde ${fmtDate(c.anchor_date)}`;
  if (s.type === 'flexible') return `${hhmm(c.daily_minutes)}/dia, ${c.days.map((d) => WEEKDAYS[d]).join(', ')}`;
  return `Ciclo de ${c.cycle?.length} dias desde ${fmtDate(c.cycle_start)}`;
}

export default function Schedules() {
  const { data, loading, error, reload } = useLoad(() => api('/org/schedules'));
  const [edit, setEdit] = useState(null);
  const [prev, setPrev] = useState(null);
  return (
    <>
      <PageHead title="Horários e escalas" subtitle="Jornadas usadas para calcular horas previstas, atrasos, extras e banco de horas.">
        <button className="btn btn-primary" onClick={() => setEdit({ type: 'weekly' })}><Plus /> Nova escala</button>
      </PageHead>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : <div className="card table-wrap">
        {!data.length ? <Empty /> : <table className="table"><thead><tr><th>Escala</th><th>Tipo</th><th>Configuração</th><th>Tolerância</th><th>Funcionários</th><th /></tr></thead>
          <tbody>{data.map((s) => <tr key={s.id}><td><b>{s.name}</b> {!s.active && <Badge>Inativa</Badge>}</td><td>{TYPES[s.type].split(' (')[0]}</td><td className="wrap subtle">{describe(s)}</td>
            <td>{s.tolerance_min ?? 'padrão da empresa'}{s.tolerance_min != null ? ' min' : ''}</td><td>{s.employees}</td>
            <td className="actions"><button className="btn btn-sm btn-ghost" onClick={() => setPrev(s)} title="Pré-visualizar"><Eye /></button><button className="btn btn-sm btn-ghost" onClick={() => setEdit(s)} title="Editar"><Pencil /></button></td></tr>)}</tbody></table>}
      </div>}
      {edit && <ScheduleForm s={edit} onClose={() => setEdit(null)} onDone={reload} />}
      {prev && <Preview s={prev} onClose={() => setPrev(null)} />}
    </>
  );
}

function Preview({ s, onClose }) {
  const { data } = useLoad(() => api(`/org/schedules/${s.id}/preview`), [s.id]);
  return <Modal title={`Próximos 14 dias — ${s.name}`} onClose={onClose}>{!data ? <Loading /> :
    <table className="table"><tbody>{data.map((d) => <tr key={d.date}><td>{fmtDate(d.date)} {WEEKDAYS[new Date(`${d.date}T12:00:00Z`).getUTCDay()]}</td>
      <td>{d.workday ? (d.flexible ? `Flexível — ${hhmm(d.expectedMin)}` : `${hhmm(d.start)} – ${hhmm(d.end % 1440)}${d.end > 1440 ? ' (+1 dia)' : ''}`) : <Badge>{d.reason}</Badge>}</td>
      <td>{d.workday ? `${hhmm(d.expectedMin)} previstas` : ''}</td></tr>)}</tbody></table>}</Modal>;
}

function ShiftEditor({ value, onChange }) {
  const v = value || blankShift;
  const set = (k, x) => onChange({ ...v, [k]: x || null });
  return <div className="row" style={{ gap: 6 }}>
    <input type="time" className="input" style={{ width: 110 }} value={v.start} onChange={(e) => set('start', e.target.value)} aria-label="Início" />
    <span>às</span><input type="time" className="input" style={{ width: 110 }} value={v.end} onChange={(e) => set('end', e.target.value)} aria-label="Fim" />
    <span className="subtle">intervalo</span><input type="time" className="input" style={{ width: 110 }} value={v.break_start || ''} onChange={(e) => set('break_start', e.target.value)} aria-label="Início do intervalo" />
    <span>–</span><input type="time" className="input" style={{ width: 110 }} value={v.break_end || ''} onChange={(e) => set('break_end', e.target.value)} aria-label="Fim do intervalo" />
  </div>;
}

function ScheduleForm({ s, onClose, onDone }) {
  const isNew = !s.id;
  const [name, setName] = useState(s.name || '');
  const [type, setType] = useState(s.type || 'weekly');
  const [tol, setTol] = useState(s.tolerance_min ?? '');
  const [active, setActive] = useState(s.active ?? true);
  const [cfg, setCfg] = useState(() => ({
    weekly: s.type === 'weekly' ? s.config : { days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, d >= 1 && d <= 5 ? blankShift : null])) },
    '12x36': s.type === '12x36' ? s.config : { start: '07:00', end: '19:00', break_min: 60, anchor_date: new Date().toISOString().slice(0, 10) },
    flexible: s.type === 'flexible' ? s.config : { daily_minutes: 480, break_min: 60, days: [1, 2, 3, 4, 5], window_start: '06:00', window_end: '22:00' },
    custom: s.type === 'custom' ? s.config : { cycle_start: new Date().toISOString().slice(0, 10), cycle: [blankShift, blankShift, null] },
  }));
  const [run, busy] = useAction();
  const c = cfg[type];
  const setC = (patch) => setCfg((x) => ({ ...x, [type]: { ...x[type], ...patch } }));
  const save = () => run(() => api(isNew ? '/org/schedules' : `/org/schedules/${s.id}`, { method: isNew ? 'POST' : 'PUT',
    body: { name, type, config: cfg[type], tolerance_min: tol === '' ? null : Number(tol), ...(isNew ? {} : { active }) } }), 'Escala salva.').then(() => { onDone(); onClose(); });
  return (
    <Modal title={isNew ? 'Nova escala' : `Editar — ${s.name}`} wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy || !name} onClick={save}>Salvar</button></>}>
      <div className="stack">
        <div className="form-grid">
          <Field label="Nome"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Tipo"><select className="input" value={type} onChange={(e) => setType(e.target.value)} disabled={!isNew}>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Tolerância de atraso (min)" hint="Vazio = padrão da empresa"><input type="number" min="0" max="60" className="input" value={tol} onChange={(e) => setTol(e.target.value)} /></Field>
          {!isNew && <Field label="Status"><select className="input" value={String(active)} onChange={(e) => setActive(e.target.value === 'true')}><option value="true">Ativa</option><option value="false">Inativa</option></select></Field>}
        </div>
        {type === 'weekly' && <div className="stack">
          <span className="subtle">Turno noturno: informe o fim menor que o início (ex.: 22:00 às 06:00). Dias desmarcados são folga.</span>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="row">
            <label className="check" style={{ width: 70 }}><input type="checkbox" checked={!!c.days[d]} onChange={(e) => setC({ days: { ...c.days, [d]: e.target.checked ? blankShift : null } })} />{WEEKDAYS[d]}</label>
            {c.days[d] ? <ShiftEditor value={c.days[d]} onChange={(v) => setC({ days: { ...c.days, [d]: v } })} /> : <span className="subtle">Folga</span>}
          </div>)}
        </div>}
        {type === '12x36' && <div className="form-grid">
          <Field label="Início"><input type="time" className="input" value={c.start} onChange={(e) => setC({ start: e.target.value })} /></Field>
          <Field label="Fim"><input type="time" className="input" value={c.end} onChange={(e) => setC({ end: e.target.value })} /></Field>
          <Field label="Intervalo (min)"><input type="number" className="input" value={c.break_min} onChange={(e) => setC({ break_min: Number(e.target.value) })} /></Field>
          <Field label="Primeiro dia trabalhado (referência do ciclo)"><input type="date" className="input" value={c.anchor_date} onChange={(e) => setC({ anchor_date: e.target.value })} /></Field>
        </div>}
        {type === 'flexible' && <div className="form-grid">
          <Field label="Horas diárias (min)"><input type="number" className="input" value={c.daily_minutes} onChange={(e) => setC({ daily_minutes: Number(e.target.value) })} /></Field>
          <Field label="Intervalo mínimo (min)"><input type="number" className="input" value={c.break_min} onChange={(e) => setC({ break_min: Number(e.target.value) })} /></Field>
          <Field label="Janela de início"><input type="time" className="input" value={c.window_start} onChange={(e) => setC({ window_start: e.target.value })} /></Field>
          <Field label="Janela de fim"><input type="time" className="input" value={c.window_end} onChange={(e) => setC({ window_end: e.target.value })} /></Field>
          <div className="full row">{[1, 2, 3, 4, 5, 6, 0].map((d) => <label key={d} className="check"><input type="checkbox" checked={c.days.includes(d)} onChange={(e) => setC({ days: e.target.checked ? [...c.days, d] : c.days.filter((x) => x !== d) })} />{WEEKDAYS[d]}</label>)}</div>
        </div>}
        {type === 'custom' && <div className="stack">
          <Field label="Início do ciclo"><input type="date" className="input" style={{ maxWidth: 200 }} value={c.cycle_start} onChange={(e) => setC({ cycle_start: e.target.value })} /></Field>
          {c.cycle.map((d, i) => <div key={i} className="row"><b style={{ width: 60 }}>Dia {i + 1}</b>
            <label className="check"><input type="checkbox" checked={!!d} onChange={(e) => setC({ cycle: c.cycle.map((x, j) => (j === i ? (e.target.checked ? blankShift : null) : x)) })} />Trabalha</label>
            {d && <ShiftEditor value={d} onChange={(v) => setC({ cycle: c.cycle.map((x, j) => (j === i ? v : x)) })} />}
            <button className="btn btn-sm btn-ghost" onClick={() => setC({ cycle: c.cycle.filter((_, j) => j !== i) })} disabled={c.cycle.length <= 1}>Remover</button></div>)}
          <div><button className="btn btn-sm" onClick={() => setC({ cycle: [...c.cycle, null] })}><Plus /> Adicionar dia ao ciclo</button></div>
        </div>}
      </div>
    </Modal>
  );
}
