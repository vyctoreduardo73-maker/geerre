import { useState } from 'react';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { api, download, qs } from '../lib/api.js';
import { PageHead, useLoad, Loading, Alert, Empty } from '../components/ui.jsx';
import Filters, { filterQuery } from '../components/Filters.jsx';

const REPORTS = [
  ['employee', 'Ponto por funcionário'], ['presence', 'Geral de presença'], ['absences', 'Faltas'], ['lates', 'Atrasos'], ['overtime', 'Horas extras'],
  ['hour_bank', 'Banco de horas'], ['branch', 'Por filial'], ['out_of_area', 'Tentativas fora da localização'], ['suspicious', 'Registros suspeitos'],
  ['changes', 'Alterações realizadas'], ['productivity', 'Indicadores de jornada'],
];

export default function Reports({ initial = 'presence' }) {
  const [type, setType] = useState(initial);
  const [f, setF] = useState({ period: '30d' });
  const query = qs(filterQuery(f));
  const { data, loading, error } = useLoad(() => api(`/reports/${type}${query}`), [type, query]);
  return (
    <>
      <PageHead title="Relatórios" subtitle="Escolha o relatório, ajuste os filtros e exporte em PDF, Excel ou CSV.">
        <button className="btn" onClick={() => download(`/reports/${type}${qs({ ...filterQuery(f), format: 'pdf' })}`)}><FileDown /> PDF</button>
        <button className="btn" onClick={() => download(`/reports/${type}${qs({ ...filterQuery(f), format: 'xlsx' })}`)}><FileSpreadsheet /> Excel</button>
        <button className="btn" onClick={() => download(`/reports/${type}${qs({ ...filterQuery(f), format: 'csv' })}`)}><FileText /> CSV</button>
      </PageHead>
      <div className="seg" style={{ marginBottom: 12 }}>{REPORTS.map(([k, l]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>)}</div>
      <div style={{ marginBottom: 16 }}><Filters value={f} onChange={setF} /></div>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : data && (
        <div className="card">
          <div className="card-head"><div><h3>{data.title}</h3><div className="subtle">{data.subtitle}</div></div><span className="subtle">{data.rows.length} linha(s)</span></div>
          <div className="table-wrap" style={{ maxHeight: '65vh' }}>
            {!data.rows.length ? <Empty>Nenhum dado no período.</Empty> : <table className="table">
              <thead><tr>{data.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
              <tbody>{data.rows.slice(0, 1000).map((r, i) => <tr key={i}>{data.columns.map((c) => <td key={c.key} className={c.width > 18 ? 'wrap' : 'nowrap'}>{r[c.key]}</td>)}</tr>)}</tbody>
            </table>}
          </div>
          {data.summary && <div className="card-body row">{data.summary.map(([k, v]) => <span key={k} className="badge">{k}: {v}</span>)}</div>}
          {data.rows.length > 1000 && <div className="card-body subtle">Exibindo 1000 linhas. Exporte para ver tudo.</div>}
        </div>
      )}
    </>
  );
}
