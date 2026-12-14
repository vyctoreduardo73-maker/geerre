import { useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Empty, Badge, Confirm } from '../components/ui.jsx';
import { fmtDate } from '../lib/format.js';

const KINDS = {
  departments: { title: 'Departamentos', subtitle: 'Organização das equipes.', fields: [['name', 'Nome', 'text']], cols: [['name', 'Departamento'], ['employees', 'Funcionários']] },
  branches: { title: 'Filiais', subtitle: 'Unidades da empresa.', fields: [['name', 'Nome', 'text'], ['address', 'Endereço', 'text']], cols: [['name', 'Filial'], ['address', 'Endereço'], ['employees', 'Funcionários'], ['locations', 'Locais']] },
  holidays: { title: 'Feriados', subtitle: 'Datas sem jornada prevista (trabalho nesses dias conta como hora extra).', fields: [['date', 'Data', 'date'], ['name', 'Nome', 'text'], ['branch_id', 'Filial (vazio = todas)', 'branch']],
    cols: [['date', 'Data', fmtDate], ['name', 'Feriado'], ['branch', 'Abrangência', (v) => v || 'Todas as filiais']] },
};

export default function SimpleCrud({ kind }) {
  const k = KINDS[kind];
  const { data, loading, error, reload } = useLoad(() => api(`/org/${kind}`), [kind]);
  const { data: branches } = useLoad(() => (kind === 'holidays' ? api('/org/branches') : Promise.resolve([])), [kind]);
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const [run, busy] = useAction();
  const save = () => {
    const body = Object.fromEntries(k.fields.map(([f]) => [f, edit[f] || null]));
    return run(() => api(edit.id ? `/org/${kind}/${edit.id}` : `/org/${kind}`, { method: edit.id ? 'PUT' : 'POST', body }), 'Salvo.').then(() => { setEdit(null); reload(); });
  };
  return (
    <>
      <PageHead title={k.title} subtitle={k.subtitle}><button className="btn btn-primary" onClick={() => setEdit({})}><Plus /> Adicionar</button></PageHead>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : <div className="card table-wrap">
        {!data.length ? <Empty /> : <table className="table"><thead><tr>{k.cols.map(([c, l]) => <th key={c}>{l}</th>)}<th /></tr></thead>
          <tbody>{data.map((r) => <tr key={r.id}>{k.cols.map(([c, , fmt]) => <td key={c}>{fmt ? fmt(r[c]) : r[c] ?? '—'}{c === 'name' && r.active === false && <> <Badge>Inativo</Badge></>}</td>)}
            <td className="actions"><button className="btn btn-sm btn-ghost" onClick={() => setEdit(r)} aria-label="Editar"><Pencil /></button><button className="btn btn-sm btn-ghost" onClick={() => setDel(r)} aria-label="Excluir"><Trash2 /></button></td></tr>)}</tbody></table>}
      </div>}
      {edit && <Modal title={edit.id ? 'Editar' : 'Adicionar'} onClose={() => setEdit(null)} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn btn-primary" disabled={busy} onClick={save}>Salvar</button></>}>
        <div className="stack">{k.fields.map(([f, l, t]) => <Field key={f} label={l}>{t === 'branch'
          ? <select className="input" value={edit[f] || ''} onChange={(e) => setEdit({ ...edit, [f]: e.target.value })}><option value="">Todas</option>{branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          : <input type={t} className="input" value={edit[f] || ''} onChange={(e) => setEdit({ ...edit, [f]: e.target.value })} />}</Field>)}</div>
      </Modal>}
      {del && <Confirm title="Excluir registro" danger message={`Excluir "${del.name}"? Esta ação é registrada na auditoria.`} confirmLabel="Excluir"
        onConfirm={() => run(() => api(`/org/${kind}/${del.id}`, { method: 'DELETE' }), 'Excluído.').then(reload)} onClose={() => setDel(null)} />}
    </>
  );
}
