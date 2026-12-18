'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { startOfMonth, endOfMonth, startOfDay, addDays, startOfWeek, addWeeks, startOfYear, addMonths, subDays, subWeeks, subMonths } from 'date-fns';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { CalendarDays, CalendarClock, CheckCircle2, Clock3, XCircle, AlertTriangle, Users, Percent, Plus, RefreshCw, Repeat, PlayCircle } from 'lucide-react';
import { api, qs } from '@/lib/client';
import { fmt, fTime, fDate } from '@/lib/dates';
import { useApp } from '@/components/app-context';
import { Loading, PageHeader, StatCard, StatusBadge, EmptyState } from '@/components/ui';

type Appt = { id: string; code: number; startAt: string; endAt: string; status: string; type: string; subject: string; client: { name: string }; employee: { name: string; color: string }; rescheduleReason?: string | null };
type Data = {
  kpis: { total: number; today: number; completed: number; pending: number; canceled: number; notDone: number; late: number; clients: number; completionRate: number };
  series: { bucket: string; completed: number; pending: number; canceled: number; total: number }[];
  byEmployee: { id: string; name: string; color: string; total: number; completed: number; notDone: number; late: number; rate: number }[];
  byClient: { id: string; name: string; total: number; completed: number }[];
  upcoming: Appt[]; rescheduleRequests: Appt[]; inProgress: Appt[];
};

const PERIODS = {
  month: { label: 'Este mês', range: () => [startOfMonth(new Date()), addDays(endOfMonth(new Date()), 0)] },
  week: { label: 'Esta semana', range: () => [startOfWeek(new Date(), { weekStartsOn: 1 }), addWeeks(startOfWeek(new Date(), { weekStartsOn: 1 }), 1)] },
  last30: { label: 'Últimos 30 dias', range: () => [subDays(startOfDay(new Date()), 29), addDays(startOfDay(new Date()), 1)] },
  year: { label: 'Este ano', range: () => [startOfYear(new Date()), addMonths(startOfYear(new Date()), 12)] },
} as const;
type PeriodKey = keyof typeof PERIODS;

const GRAN = {
  day: { label: 'Dia', from: () => subDays(startOfDay(new Date()), 20), to: () => addDays(startOfDay(new Date()), 10), f: 'dd/MM' },
  week: { label: 'Semana', from: () => subWeeks(startOfWeek(new Date(), { weekStartsOn: 1 }), 9), to: () => addWeeks(startOfWeek(new Date(), { weekStartsOn: 1 }), 3), f: "'Sem' dd/MM" },
  month: { label: 'Mês', from: () => subMonths(startOfMonth(new Date()), 10), to: () => addMonths(startOfMonth(new Date()), 2), f: 'MMM/yy' },
} as const;
type GranKey = keyof typeof GRAN;

// bucket vem como horário local "cru" do banco → lê em UTC
const bucketDate = (s: string) => { const d = new Date(s); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };

function ChartTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-800">
      <p className="mb-1 font-semibold text-slate-800 dark:text-slate-100">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />{p.name}: <b className="tabular-nums text-slate-900 dark:text-white">{p.value}</b>
        </p>
      ))}
    </div>
  );
}

export function Dashboard() {
  const { colors, me } = useApp();
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [gran, setGran] = useState<GranKey>('day');
  const [data, setData] = useState<Data | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const [from, to] = PERIODS[period].range();
    const t0 = startOfDay(new Date());
    const g = GRAN[gran];
    api<Data>('/api/dashboard' + qs({
      from: from.toISOString(), to: to.toISOString(), todayStart: t0.toISOString(), todayEnd: addDays(t0, 1).toISOString(),
      seriesFrom: g.from().toISOString(), seriesTo: g.to().toISOString(), granularity: gran, tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })).then(setData).catch(() => {});
  }, [period, gran, tick]);

  // Atualização automática a cada 60s
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 60_000); return () => clearInterval(t); }, []);

  const series = useMemo(() => (data?.series ?? []).map((s) => ({ ...s, label: fmt(bucketDate(s.bucket), GRAN[gran].f) })), [data, gran]);
  const grid = 'rgba(148,163,184,0.25)';
  const axis = { fontSize: 11, fill: '#94a3b8' };

  if (!data) return <Loading />;
  const k = data.kpis;
  const Card = ({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) => (
    <section className="card p-5"><div className="mb-4 flex items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{action}</div>{children}</section>
  );
  const ApptRow = ({ a, extra }: { a: Appt; extra?: React.ReactNode }) => (
    <li>
      <Link href={`/visitas/${a.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60">
        <div className="w-14 shrink-0 text-center"><p className="text-xs text-slate-500">{fDate(a.startAt).slice(0, 5)}</p><p className="font-bold tabular-nums">{fTime(a.startAt)}</p></div>
        <span className="h-9 w-1 shrink-0 rounded-full" style={{ background: a.employee.color }} />
        <div className="min-w-0 flex-1"><p className="truncate font-medium">{a.client.name}</p><p className="truncate text-xs text-slate-500">{a.type} · {a.employee.name}</p>{extra}</div>
        <StatusBadge status={a.status} startAt={a.startAt} size="sm" />
      </Link>
    </li>
  );

  return (
    <div>
      <PageHeader title={`Olá, ${me?.user.name.split(' ')[0] ?? ''}`} subtitle="Visão geral das visitas da empresa. Atualiza automaticamente."
        actions={<>
          <select className="input w-auto py-2" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} aria-label="Período">
            {Object.entries(PERIODS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
          <button className="btn-secondary" onClick={() => setTick((x) => x + 1)} aria-label="Atualizar"><RefreshCw className="h-4 w-4" /></button>
          <Link href="/visitas/nova" className="btn-primary"><Plus className="h-4 w-4" />Agendar visita</Link>
        </>} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Total no período" value={k.total} icon={CalendarDays} color="#475569" href="/visitas" />
        <StatCard label="Visitas de hoje" value={k.today} icon={CalendarClock} color={colors.SCHEDULED} href="/agenda" />
        <StatCard label="Realizadas" value={k.completed} icon={CheckCircle2} color={colors.COMPLETED} href="/visitas?status=COMPLETED" />
        <StatCard label="Pendentes" value={k.pending} icon={Clock3} color={colors.IN_PROGRESS} href="/visitas?status=SCHEDULED,CONFIRMED,RESCHEDULED,EN_ROUTE,IN_PROGRESS" />
        <StatCard label="Atrasadas" value={k.late} icon={AlertTriangle} color={colors.LATE} hint="sem início registrado" href="/visitas?status=LATE" />
        <StatCard label="Canceladas" value={k.canceled} icon={XCircle} color={colors.CANCELED} href="/visitas?status=CANCELED" />
        <StatCard label="Não realizadas" value={k.notDone} icon={XCircle} color="#9f1239" href="/visitas?status=NOT_DONE" />
        <StatCard label="Clientes" value={k.clients} icon={Users} color="#0891b2" href="/clientes" />
        <StatCard label="Taxa de conclusão" value={`${k.completionRate.toLocaleString('pt-BR')}%`} icon={Percent} color={colors.COMPLETED} hint="exclui canceladas" />
        <StatCard label="Em campo agora" value={data.inProgress.length} icon={PlayCircle} color={colors.IN_PROGRESS} />
      </div>

      {data.rescheduleRequests.length > 0 && (
        <section className="card mt-6 border-amber-300 bg-amber-50/60 p-5 dark:border-amber-800 dark:bg-amber-950/20">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300"><Repeat className="h-4 w-4" />Solicitações de reagendamento ({data.rescheduleRequests.length})</h2>
          <ul className="divide-y divide-amber-200/60 dark:divide-amber-900/40">{data.rescheduleRequests.map((a) => <ApptRow key={a.id} a={a} extra={<p className="truncate text-xs text-amber-700 dark:text-amber-400">Motivo: {a.rescheduleReason}</p>} />)}</ul>
        </section>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card title="Visitas por período" action={
            <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800" role="tablist">
              {Object.entries(GRAN).map(([k, g]) => (
                <button key={k} role="tab" aria-selected={gran === k} onClick={() => setGran(k as GranKey)} className={`rounded-lg px-3 py-1.5 ${gran === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{g.label}</button>
              ))}
            </div>}>
            <div className="h-72">
              {series.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series} margin={{ top: 4, right: 4, left: -20, bottom: 0 }} barCategoryGap="25%">
                    <CartesianGrid stroke={grid} vertical={false} />
                    <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
                    <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(148,163,184,0.12)' }} />
                    <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="completed" name="Realizadas" stackId="a" fill={colors.COMPLETED} stroke="var(--surface, #fff)" strokeWidth={1} />
                    <Bar dataKey="pending" name="Pendentes" stackId="a" fill={colors.SCHEDULED} stroke="var(--surface, #fff)" strokeWidth={1} />
                    <Bar dataKey="canceled" name="Canceladas / não realizadas" stackId="a" fill={colors.CANCELED} stroke="var(--surface, #fff)" strokeWidth={1} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <EmptyState icon={CalendarDays} title="Sem visitas no intervalo" />}
            </div>
          </Card>
        </div>

        <Card title="Realizadas x pendentes">
          <div className="flex flex-col items-center justify-center py-2">
            <p className="text-5xl font-bold tabular-nums">{k.completionRate.toLocaleString('pt-BR')}<span className="text-2xl text-slate-400">%</span></p>
            <p className="mt-1 text-sm text-slate-500">das visitas do período foram concluídas</p>
            <div className="mt-6 flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img" aria-label={`Realizadas ${k.completed}, pendentes ${k.pending}, canceladas e não realizadas ${k.canceled + k.notDone}`}>
              {[{ v: k.completed, c: colors.COMPLETED }, { v: k.pending, c: colors.SCHEDULED }, { v: k.canceled + k.notDone, c: colors.CANCELED }].map((s, i) => k.total ? <div key={i} style={{ width: `${(s.v / k.total) * 100}%`, background: s.c }} /> : null)}
            </div>
            <dl className="mt-4 grid w-full grid-cols-3 gap-2 text-center text-xs">
              {[{ l: 'Realizadas', v: k.completed, c: colors.COMPLETED }, { l: 'Pendentes', v: k.pending, c: colors.SCHEDULED }, { l: 'Canc./não real.', v: k.canceled + k.notDone, c: colors.CANCELED }].map((s) => (
                <div key={s.l}><dt className="flex items-center justify-center gap-1 text-slate-500"><span className="h-2 w-2 rounded-sm" style={{ background: s.c }} />{s.l}</dt><dd className="text-lg font-bold tabular-nums">{s.v}</dd></div>
              ))}
            </dl>
          </div>
        </Card>

        <Card title="Desempenho dos funcionários">
          {data.byEmployee.length ? (
            <ul className="space-y-3">
              {data.byEmployee.map((e) => (
                <li key={e.id}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-medium"><span className="h-2.5 w-2.5 rounded-full" style={{ background: e.color }} />{e.name}</span>
                    <span className="tabular-nums text-slate-500"><b className="text-slate-900 dark:text-white">{e.completed}</b>/{e.total} · {e.rate}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full" style={{ width: `${e.rate}%`, background: colors.COMPLETED }} /></div>
                  {(e.late > 0 || e.notDone > 0) && <p className="mt-0.5 text-xs text-slate-500">{e.late > 0 && <span style={{ color: colors.LATE }}>{e.late} atrasada(s) </span>}{e.notDone > 0 && <span>{e.notDone} não realizada(s)</span>}</p>}
                </li>
              ))}
            </ul>
          ) : <EmptyState title="Nenhum funcionário" />}
        </Card>

        <Card title="Visitas por funcionário">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.byEmployee} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={grid} horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" width={110} tick={{ ...axis, fill: '#64748b' }} tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(148,163,184,0.12)' }} />
                <Bar dataKey="total" name="Visitas" fill={colors.SCHEDULED} radius={[0, 4, 4, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Visitas por cliente (top 10)">
          <div className="h-64">
            {data.byClient.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byClient} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={grid} horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={120} tick={{ ...axis, fill: '#64748b' }} tickLine={false} axisLine={false} tickFormatter={(v: string) => (v.length > 16 ? v.slice(0, 15) + '…' : v)} />
                  <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(148,163,184,0.12)' }} />
                  <Bar dataKey="total" name="Visitas" fill="#0891b2" radius={[0, 4, 4, 0]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            ) : <EmptyState icon={Users} title="Sem visitas no período" />}
          </div>
        </Card>

        <div className="xl:col-span-2">
          <Card title="Próximas visitas" action={<Link href="/agenda" className="text-sm font-semibold text-brand-600 hover:underline">Ver calendário</Link>}>
            {data.upcoming.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{data.upcoming.map((a) => <ApptRow key={a.id} a={a} />)}</ul> : <EmptyState icon={CalendarDays} title="Nenhuma visita futura" action={<Link href="/visitas/nova" className="btn-primary">Agendar</Link>} />}
          </Card>
        </div>
        <Card title="Em campo agora">
          {data.inProgress.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{data.inProgress.map((a) => <ApptRow key={a.id} a={a} />)}</ul> : <EmptyState icon={PlayCircle} title="Nenhuma visita em andamento" />}
        </Card>
      </div>
    </div>
  );
}
