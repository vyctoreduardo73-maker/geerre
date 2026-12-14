import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, LineChart, Line } from 'recharts';
import { Users, UserCheck, UserX, Timer, Coffee, LogOut, Clock, TrendingUp, CalendarX, ShieldAlert, FileEdit, RefreshCw } from 'lucide-react';
import { api, qs } from '../lib/api.js';
import { PageHead, Stat, useLoad, Loading, Alert, Empty, Badge } from '../components/ui.jsx';
import Filters, { filterQuery } from '../components/Filters.jsx';
import { hours, fmtDate, hhmm } from '../lib/format.js';

/** Marcas do eixo em múltiplos de 15/30/60 min, para exibir h:mm legível */
function otTicks(daily) {
  const max = Math.max(0, ...daily.map((x) => x.overtime_min || 0));
  const step = max <= 60 ? 15 : max <= 180 ? 30 : 60;
  const out = [];
  for (let v = 0; v <= Math.ceil(max / step) * step; v += step) out.push(v);
  return out;
}

const axis = { fontSize: 11, fill: 'var(--text-3)' };
const grid = { stroke: 'var(--border)', strokeDasharray: '0', vertical: false };
const Tip = ({ active, payload, label, fmt = (v) => v }) => (active && payload?.length ? (
  <div className="chart-tip"><b>{label}</b>{payload.map((p) => <div key={p.dataKey}><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: p.color, marginRight: 6 }} />{p.name}: {fmt(p.value)}</div>)}</div>
) : null);

function ChartCard({ title, legend, children, empty }) {
  return (
    <div className="card">
      <div className="card-head"><h3>{title}</h3>{legend && <div className="legend">{legend.map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>}</div>
      <div className="card-body" style={{ height: 260 }}>{empty ? <Empty>Sem dados no período.</Empty> : <ResponsiveContainer>{children}</ResponsiveContainer>}</div>
    </div>
  );
}

export default function Dashboard() {
  const [f, setF] = useState({ period: 'month' });
  const { data: d, loading, error, reload } = useLoad(() => api(`/dashboard${qs(filterQuery(f))}`), [JSON.stringify(f)]);
  const S1 = 'var(--series-1)'; const S2 = 'var(--series-2)'; const S3 = 'var(--series-3)';

  return (
    <>
      <PageHead title="Dashboard" subtitle="Indicadores de jornada em tempo real e do período selecionado.">
        <button className="btn" onClick={reload}><RefreshCw /> Atualizar</button>
      </PageHead>
      <div style={{ marginBottom: 16 }}><Filters value={f} onChange={setF} /></div>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !d ? <Loading /> : d && <>
        <h3 style={{ margin: '4px 0 10px' }}>Agora</h3>
        <div className="stats" style={{ marginBottom: 20 }}>
          <Stat label="Total de funcionários" value={d.live.total} icon={Users} tone="info" />
          <Stat label="Presentes" value={d.live.present} icon={UserCheck} tone="good" sub="trabalhando agora" />
          <Stat label="Em intervalo" value={d.live.on_break} icon={Coffee} />
          <Stat label="Expediente encerrado" value={d.live.finished} icon={LogOut} />
          <Stat label="Ausentes" value={d.live.absent} icon={UserX} tone="bad" sub={`${d.live.waiting} aguardando horário · ${d.live.not_expected} de folga`} />
          <Stat label="Atrasados hoje" value={d.live.late} icon={Timer} tone="warn" />
        </div>
        <h3 style={{ margin: '4px 0 10px' }}>Período {fmtDate(d.period.from)} a {fmtDate(d.period.to)}</h3>
        <div className="stats" style={{ marginBottom: 20 }}>
          <Stat label="Horas trabalhadas" value={hours(d.totals.worked_min)} icon={Clock} tone="info" />
          <Stat label="Horas extras" value={hours(d.totals.overtime_min)} icon={TrendingUp} tone="good" />
          <Stat label="Faltas" value={d.totals.absences} icon={CalendarX} tone="bad" />
          <Stat label="Atrasos (h:mm)" value={hhmm(d.totals.late_min)} icon={Timer} tone="warn" />
          <Stat label="Solicitações pendentes" value={<Link to="/solicitacoes">{d.totals.pending_requests}</Link>} icon={FileEdit} />
          <Stat label="Bloqueios hoje / suspeitos" value={<Link to="/seguranca">{d.totals.blocked_today} / {d.totals.suspicious}</Link>} icon={ShieldAlert} tone="bad" />
        </div>

        <div className="grid g2" style={{ marginBottom: 16 }}>
          <ChartCard title="Presença diária" legend={[['Presentes', S1], ['Faltas', S2]]} empty={!d.daily.length}>
            <BarChart data={d.daily.map((x) => ({ ...x, label: fmtDate(x.date).slice(0, 5) }))} barGap={2}>
              <CartesianGrid {...grid} /><XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={28} />
              <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-3)' }} />
              <Bar dataKey="present" name="Presentes" fill={S1} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="absent" name="Faltas" fill={S2} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ChartCard>
          <ChartCard title="Horas extras por dia" empty={!d.daily.some((x) => x.overtime_min)}>
            <LineChart data={d.daily.map((x) => ({ label: fmtDate(x.date).slice(0, 5), m: x.overtime_min }))}>
              <CartesianGrid {...grid} /><XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} />
              <YAxis tick={axis} tickLine={false} axisLine={false} width={40} allowDecimals={false} tickFormatter={hhmm} ticks={otTicks(d.daily)} />
              <Tooltip content={<Tip fmt={hhmm} />} />
              <Line dataKey="m" name="Horas extras" stroke={S1} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ChartCard>
          <ChartCard title="Atrasos por funcionário (minutos)" empty={!d.late_by_employee.length}>
            <BarChart data={d.late_by_employee} layout="vertical" margin={{ left: 10 }}>
              <CartesianGrid {...grid} horizontal={false} vertical /><XAxis type="number" tick={axis} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="name" tick={axis} width={130} tickLine={false} axisLine={false} />
              <Tooltip content={<Tip fmt={(v) => `${v} min`} />} cursor={{ fill: 'var(--surface-3)' }} />
              <Bar dataKey="late_min" name="Atraso" fill={S2} radius={[0, 4, 4, 0]} maxBarSize={18} />
            </BarChart>
          </ChartCard>
          <ChartCard title="Registros por filial" empty={!d.by_branch.length}>
            <BarChart data={d.by_branch}>
              <CartesianGrid {...grid} /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={36} />
              <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-3)' }} />
              <Bar dataKey="punches" name="Registros" fill={S3} radius={[4, 4, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ChartCard>
          <ChartCard title="Comparativo mensal — horas trabalhadas" empty={!d.monthly.length}>
            <BarChart data={d.monthly.map((m) => ({ ...m, label: m.month.split('-').reverse().join('/') }))}>
              <CartesianGrid {...grid} /><XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} width={40} unit="h" />
              <Tooltip content={<Tip fmt={(v) => `${v} h`} />} cursor={{ fill: 'var(--surface-3)' }} />
              <Bar dataKey="worked_h" name="Horas trabalhadas" fill={S1} radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ChartCard>
          <ChartCard title="Comparativo mensal — faltas e atrasos" legend={[['Faltas', S2], ['Dias com atraso', S1]]} empty={!d.monthly.length}>
            <BarChart data={d.monthly.map((m) => ({ ...m, label: m.month.split('-').reverse().join('/') }))} barGap={2}>
              <CartesianGrid {...grid} /><XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={30} />
              <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-3)' }} />
              <Bar dataKey="absences" name="Faltas" fill={S2} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="lates" name="Dias com atraso" fill={S1} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ChartCard>
        </div>
        <div className="card">
          <div className="card-head"><h3>Presentes por unidade</h3><Link to="/presenca" className="btn btn-sm">Ver painel completo</Link></div>
          <div className="card-body grid g3">
            {d.by_unit.map((u) => (
              <div key={u.id} className="card card-pad" style={{ boxShadow: 'none' }}>
                <div className="row between"><b>{u.name}</b><Badge tone={u.present.length ? 'b-good' : ''}>{u.present.length} presente(s)</Badge></div>
                <div className="subtle" style={{ marginTop: 6 }}>{u.present.join(', ') || 'Ninguém no momento'}</div>
              </div>
            ))}
          </div>
        </div>
      </>}
    </>
  );
}
