import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileDown, FileSpreadsheet, PenLine, CheckCircle2, Printer } from 'lucide-react';
import { api, download, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Loading, Alert, Stat, Modal, Field, useAction, Badge } from '../components/ui.jsx';
import { hhmm, fmtDate, weekday, fmtDateTime } from '../lib/format.js';

const curMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);

export default function Timesheet() {
  const { me, isStaff } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [month, setMonth] = useState(sp.get('month') || curMonth());
  const [employeeId, setEmployeeId] = useState(sp.get('employee_id') || me.user.employee_id || '');
  const [employees, setEmployees] = useState([]);
  const [sign, setSign] = useState(false);
  useEffect(() => { if (isStaff) api('/employees').then((l) => { setEmployees(l); if (!employeeId && l[0]) setEmployeeId(l[0].id); }).catch(() => {}); }, [isStaff]); // eslint-disable-line
  useEffect(() => { setSp({ month, ...(employeeId ? { employee_id: employeeId } : {}) }, { replace: true }); }, [month, employeeId]); // eslint-disable-line
  const { data: t, loading, error, reload } = useLoad(() => (employeeId ? api(`/timesheet${qs({ employee_id: employeeId, month })}`) : Promise.resolve(null)), [employeeId, month]);
  const own = employeeId === me.user.employee_id;
  const q = qs({ employee_id: employeeId, month });
  const pick = (d, type) => d.punches.filter((p) => p.type === type).map((p) => <div key={p.id} title={p.source === 'adjustment' ? 'Inclusão por ajuste aprovado' : p.location_name}>{p.time}{p.source === 'adjustment' ? '*' : ''}</div>);

  return (
    <>
      <PageHead title="Espelho de ponto" subtitle={t ? `${t.employee.full_name} · Matrícula ${t.employee.registration} · Escala: ${t.employee.schedule || 'não definida'}` : ''}>
        {isStaff && <select className="input" style={{ width: 240 }} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="Funcionário">
          {me.user.employee_id && !employees.some((e) => e.id === me.user.employee_id) && <option value={me.user.employee_id}>Meu espelho</option>}
          {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select>}
        <input type="month" className="input" style={{ width: 160 }} value={month} max={curMonth()} onChange={(e) => setMonth(e.target.value)} aria-label="Mês" />
        <button className="btn" onClick={() => download(`/timesheet/export.pdf${q}`)} disabled={!t}><FileDown /> PDF</button>
        <button className="btn" onClick={() => download(`/timesheet/export.xlsx${q}`)} disabled={!t}><FileSpreadsheet /> Excel</button>
        <button className="btn btn-ghost btn-icon" onClick={() => print()} title="Imprimir" aria-label="Imprimir"><Printer /></button>
      </PageHead>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {!employeeId && <Alert tone="info">Selecione um funcionário.</Alert>}
      {loading && !t ? <Loading /> : t && <>
        <div className="stats" style={{ marginBottom: 16 }}>
          <Stat label="Previstas" value={hhmm(t.totals.expected_min)} />
          <Stat label="Trabalhadas" value={hhmm(t.totals.worked_min)} tone="info" />
          <Stat label="Horas extras" value={hhmm(t.totals.overtime_min)} tone="good" />
          <Stat label="Atrasos" value={hhmm(t.totals.late_min)} tone="warn" sub={`${t.totals.late_days} dia(s)`} />
          <Stat label="Faltas" value={t.totals.absences} tone="bad" />
          <Stat label="Saldo do mês" value={hhmm(t.totals.balance_min)} tone={t.totals.balance_min < 0 ? 'bad' : 'good'} />
          <Stat label="Banco de horas" value={hhmm(t.hour_bank.balance_min)} tone={t.hour_bank.balance_min < 0 ? 'bad' : 'good'} sub="acumulado" />
        </div>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="table-wrap">
            <table className="table num">
              <thead><tr><th>Data</th><th>Entrada</th><th>Saída intervalo</th><th>Retorno</th><th>Saída</th><th>Previsto</th><th>Trabalhado</th><th>Extras</th><th>Atraso</th><th>Saldo</th><th>Ocorrências</th></tr></thead>
              <tbody>
                {t.days.map((d) => (
                  <tr key={d.date} style={!d.workday && !d.punches.length ? { color: 'var(--text-3)' } : undefined}>
                    <td className="nowrap"><b>{fmtDate(d.date).slice(0, 5)}</b> <span className="subtle">{weekday(d.date)}</span></td>
                    <td>{pick(d, 'entry')}</td><td>{pick(d, 'break_out')}</td><td>{pick(d, 'break_in')}</td><td>{pick(d, 'exit')}</td>
                    <td>{d.expected_min ? hhmm(d.expected_min) : '—'}</td>
                    <td>{d.worked_min || d.punches.length ? hhmm(d.worked_min) : '—'}</td>
                    <td style={{ color: d.overtime_min ? 'var(--good)' : undefined }}>{d.overtime_min ? hhmm(d.overtime_min) : ''}</td>
                    <td style={{ color: d.late_min ? 'var(--warn)' : undefined }}>{d.late_min ? hhmm(d.late_min) : ''}</td>
                    <td style={{ color: d.balance_min < 0 ? 'var(--bad)' : d.balance_min > 0 ? 'var(--good)' : undefined }}>{d.balance_min ? hhmm(d.balance_min) : ''}</td>
                    <td className="wrap">{d.occurrences.map((o) => <Badge key={o} tone={o === 'Falta' || o.startsWith('Registro incompleto') ? 'b-bad' : o.startsWith('Atraso') || o.startsWith('Saída antecipada') ? 'b-warn' : o.startsWith('Hora extra') ? 'b-good' : ''}>{o}</Badge>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-body subtle">* Marcação incluída por ajuste aprovado (o registro original é preservado na auditoria).</div>
        </div>
        <div className="card card-pad row between">
          {t.signature
            ? <Alert tone="good" title="Espelho assinado eletronicamente">Assinado em {fmtDateTime(t.signature.signed_at)} · hash <span className="mono">{t.signature.data_hash.slice(0, 16)}…</span></Alert>
            : <span className="muted">Espelho ainda não assinado pelo funcionário.</span>}
          {own && !t.signature && <button className="btn btn-primary" onClick={() => setSign(true)}><PenLine /> Assinar espelho</button>}
        </div>
      </>}
      {sign && <SignModal month={month} onClose={() => setSign(false)} onDone={reload} />}
    </>
  );
}

function SignModal({ month, onClose, onDone }) {
  const [pw, setPw] = useState('');
  const [run, busy] = useAction();
  return (
    <Modal title={`Assinar espelho de ${month.split('-').reverse().join('/')}`} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancelar</button>
      <button className="btn btn-primary" disabled={busy || !pw} onClick={() => run(() => api('/timesheet/sign', { method: 'POST', body: { month, password: pw } }), 'Espelho assinado.').then(() => { onDone(); onClose(); })}><CheckCircle2 /> Confirmar assinatura</button>
    </>}>
      <div className="stack">
        <p>Ao assinar, você declara que conferiu as marcações do período. A assinatura registra data, hora, IP e um hash (SHA-256) do conteúdo; qualquer alteração posterior torna-se detectável.</p>
        <Field label="Confirme sua senha"><input type="password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></Field>
      </div>
    </Modal>
  );
}
