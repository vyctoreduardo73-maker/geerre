'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isToday, startOfDay, startOfMonth, startOfWeek, subDays, subMonths, subWeeks,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Plus, MapPin, User, Clock, ExternalLink } from 'lucide-react';
import { api, qs } from '@/lib/client';
import { fTime, fmt, toDateInput } from '@/lib/dates';
import { COLOR_GROUP_LABEL, colorGroup, displayStatus, STATUS_LABEL, type ColorGroup } from '@/lib/constants';
import { useApp } from '@/components/app-context';
import { Loading, Modal, PriorityBadge, Spinner, StatusBadge } from '@/components/ui';

type Ev = { id: string; code: number; startAt: string; endAt: string; status: string; type: string; subject: string; priority: string; address: string; client: { name: string }; employee: { id: string; name: string; color: string } };
type View = 'day' | 'week' | 'month';

const HOUR_PX = 56;

function layoutDay(events: Ev[]) {
  // distribui eventos sobrepostos em colunas
  const sorted = [...events].sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt));
  const cols: Ev[][] = [];
  const pos = new Map<string, { col: number; cols: number }>();
  let group: Ev[] = [];
  let groupEnd = 0;
  const flush = () => { const n = Math.max(1, ...group.map((e) => pos.get(e.id)!.col + 1)); group.forEach((e) => (pos.get(e.id)!.cols = n)); group = []; cols.length = 0; };
  for (const e of sorted) {
    const s = +new Date(e.startAt), en = +new Date(e.endAt);
    if (group.length && s >= groupEnd) flush();
    let c = cols.findIndex((col) => +new Date(col[col.length - 1].endAt) <= s);
    if (c === -1) { cols.push([e]); c = cols.length - 1; } else cols[c].push(e);
    pos.set(e.id, { col: c, cols: 1 });
    group.push(e);
    groupEnd = Math.max(groupEnd, en);
  }
  flush();
  return pos;
}

export default function AgendaPage() {
  const router = useRouter();
  const { me, colors, isStaff } = useApp();
  const [view, setView] = useState<View>('week');
  const [cursor, setCursor] = useState(() => new Date());
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [emps, setEmps] = useState<{ id: string; name: string; color: string }[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [selected, setSelected] = useState<Ev | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  // Hora atual só no navegador (o servidor usa outro fuso e geraria HTML diferente).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  useEffect(() => {
    const m = window.matchMedia('(max-width: 767px)');
    const h = () => setIsMobile(m.matches);
    h(); m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, []);
  useEffect(() => { if (isStaff) api('/api/employees').then(setEmps); }, [isStaff]);

  const range = useMemo<[Date, Date]>(() => {
    if (view === 'day') return [startOfDay(cursor), addDays(startOfDay(cursor), 1)];
    if (view === 'week') return [startOfWeek(cursor, { weekStartsOn: 0 }), addDays(endOfWeek(cursor, { weekStartsOn: 0 }), 1)].map((d) => startOfDay(d)) as [Date, Date];
    return [startOfWeek(startOfMonth(cursor)), addDays(endOfWeek(endOfMonth(cursor)), 1)].map((d) => startOfDay(d)) as [Date, Date];
  }, [view, cursor]);

  useEffect(() => {
    setEvents(null);
    api<Ev[]>('/api/appointments' + qs({ from: range[0].toISOString(), to: range[1].toISOString(), employeeId, limit: 1000 })).then(setEvents);
  }, [range, employeeId]);

  const move = (dir: 1 | -1) => setCursor((c) => view === 'day' ? (dir > 0 ? addDays(c, 1) : subDays(c, 1)) : view === 'week' ? (dir > 0 ? addWeeks(c, 1) : subWeeks(c, 1)) : (dir > 0 ? addMonths(c, 1) : subMonths(c, 1)));
  const title = view === 'day' ? format(cursor, "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR }) : view === 'week'
    ? `${format(range[0], "d 'de' MMM", { locale: ptBR })} – ${format(subDays(range[1], 1), "d 'de' MMM 'de' yyyy", { locale: ptBR })}`
    : format(cursor, "MMMM 'de' yyyy", { locale: ptBR });

  const colorOf = (e: Ev) => colors[colorGroup(displayStatus(e.status, e.startAt))];
  const dayEvents = (d: Date) => (events ?? []).filter((e) => isSameDay(new Date(e.startAt), d));
  const newAt = (d: Date, hour?: number) => { if (isStaff) router.push(`/visitas/nova${qs({ date: toDateInput(d), time: hour != null ? `${String(hour).padStart(2, '0')}:00` : undefined, employeeId })}`); };

  // faixa de horas exibida
  const [h0, h1] = useMemo(() => {
    let a = Number((me?.company.openTime ?? '08:00').slice(0, 2)), b = Number((me?.company.closeTime ?? '18:00').slice(0, 2)) + 1;
    for (const e of events ?? []) { const s = new Date(e.startAt), en = new Date(e.endAt); a = Math.min(a, s.getHours()); b = Math.max(b, en.getHours() + (en.getMinutes() ? 1 : 0)); }
    return [Math.max(0, a), Math.min(24, Math.max(b, a + 1))];
  }, [events, me]);
  const hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);

  const EventChip = ({ e, compact }: { e: Ev; compact?: boolean }) => (
    <button onClick={(ev) => { ev.stopPropagation(); setSelected(e); }} className="block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium text-white transition hover:brightness-110" style={{ background: colorOf(e) }} title={`${fTime(e.startAt)} ${e.client.name} — ${e.employee.name}`}>
      {fTime(e.startAt)} {compact ? '' : '· '}{e.client.name}
    </button>
  );

  const TimeGrid = ({ days }: { days: Date[] }) => (
    <div className="overflow-x-auto">
      <div className="min-w-[640px]">
        <div className="grid border-b border-slate-200 dark:border-slate-800" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
          <div />
          {days.map((d) => (
            <button key={+d} onClick={() => { setCursor(d); setView('day'); }} className="py-2 text-center">
              <p className="text-xs uppercase text-slate-500">{fmt(d, 'EEE')}</p>
              <p className={`mx-auto mt-0.5 grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${isToday(d) ? 'bg-brand-600 text-white' : ''}`}>{fmt(d, 'd')}</p>
            </button>
          ))}
        </div>
        <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
          <div>{hours.map((h) => <div key={h} className="relative border-b border-transparent pr-2 text-right text-[11px] text-slate-400" style={{ height: HOUR_PX }}><span className="relative -top-2">{String(h).padStart(2, '0')}:00</span></div>)}</div>
          {days.map((d) => {
            const evs = dayEvents(d);
            const pos = layoutDay(evs);
            return (
              <div key={+d} className="relative border-l border-slate-100 dark:border-slate-800">
                {hours.map((h) => <div key={h} onClick={() => newAt(d, h)} className={`border-b border-slate-100 dark:border-slate-800 ${isStaff ? 'cursor-pointer hover:bg-brand-50/50 dark:hover:bg-brand-950/20' : ''}`} style={{ height: HOUR_PX }} />)}
                {now && isToday(d) && now.getHours() >= h0 && now.getHours() < h1 && <div className="pointer-events-none absolute left-0 right-0 z-10 border-t-2 border-red-500" style={{ top: (now.getHours() - h0 + now.getMinutes() / 60) * HOUR_PX }} />}
                {evs.map((e) => {
                  const s = new Date(e.startAt), en = new Date(e.endAt);
                  const top = (s.getHours() - h0 + s.getMinutes() / 60) * HOUR_PX;
                  const height = Math.max(22, ((+en - +s) / 3600000) * HOUR_PX - 2);
                  const p = pos.get(e.id)!;
                  const c = colorOf(e);
                  return (
                    <button key={e.id} onClick={() => setSelected(e)} className="absolute z-[5] overflow-hidden rounded-lg border-l-4 px-1.5 py-1 text-left text-[11px] leading-tight shadow-sm transition hover:z-20 hover:shadow-md"
                      style={{ top, height, left: `calc(${(p.col / p.cols) * 100}% + 2px)`, width: `calc(${100 / p.cols}% - 4px)`, background: c + '26', borderColor: c, color: 'inherit' }}>
                      <p className="truncate font-semibold">{e.client.name}</p>
                      <p className="truncate tabular-nums text-slate-600 dark:text-slate-300">{fTime(e.startAt)}–{fTime(e.endAt)}</p>
                      {height > 44 && <p className="truncate text-slate-500 dark:text-slate-400">{e.employee.name} · {e.type}</p>}
                      {height > 60 && <p className="truncate font-medium" style={{ color: c }}>{STATUS_LABEL[displayStatus(e.status, e.startAt)]}</p>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  const ListView = ({ days }: { days: Date[] }) => (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {days.map((d) => {
        const evs = dayEvents(d).sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt));
        return (
          <div key={+d} className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className={`text-sm font-bold first-letter:uppercase ${isToday(d) ? 'text-brand-600' : ''}`}>{fmt(d, "EEEE, d 'de' MMM")}{isToday(d) && ' · hoje'}</p>
              {isStaff && <button className="text-brand-600" onClick={() => newAt(d)} aria-label="Agendar neste dia"><Plus className="h-5 w-5" /></button>}
            </div>
            {evs.length ? (
              <ul className="space-y-2">
                {evs.map((e) => (
                  <li key={e.id}>
                    <button onClick={() => setSelected(e)} className="flex w-full gap-3 rounded-xl border border-slate-200 p-3 text-left dark:border-slate-800">
                      <span className="w-1 shrink-0 rounded-full" style={{ background: colorOf(e) }} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{e.client.name}</p>
                        <p className="text-sm tabular-nums text-slate-500">{fTime(e.startAt)}–{fTime(e.endAt)} · {e.type}</p>
                        <p className="text-sm text-slate-500">{e.employee.name}</p>
                      </div>
                      <StatusBadge status={e.status} startAt={e.startAt} size="sm" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-400">Sem visitas</p>}
          </div>
        );
      })}
    </div>
  );

  const MonthView = () => {
    const days: Date[] = [];
    for (let d = range[0]; d < range[1]; d = addDays(d, 1)) days.push(d);
    return (
      <div>
        <div className="grid grid-cols-7 border-b border-slate-200 text-center text-xs font-semibold uppercase text-slate-500 dark:border-slate-800">
          {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <div key={d} className="py-2">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const evs = dayEvents(d).sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt));
            const max = isMobile ? 0 : 3;
            return (
              <div key={+d} onClick={() => { setCursor(d); setView('day'); }} className={`min-h-20 cursor-pointer border-b border-r border-slate-100 p-1 transition hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40 sm:min-h-28 ${isSameMonth(d, cursor) ? '' : 'bg-slate-50/60 text-slate-400 dark:bg-slate-900/40'}`}>
                <p className={`mb-1 grid h-6 w-6 place-items-center rounded-full text-xs font-semibold ${isToday(d) ? 'bg-brand-600 text-white' : ''}`}>{fmt(d, 'd')}</p>
                <div className="space-y-0.5">
                  {evs.slice(0, max).map((e) => <EventChip key={e.id} e={e} />)}
                  {isMobile && evs.length > 0 && <div className="flex flex-wrap gap-0.5">{evs.slice(0, 6).map((e) => <span key={e.id} className="h-1.5 w-1.5 rounded-full" style={{ background: colorOf(e) }} />)}</div>}
                  {!isMobile && evs.length > max && <p className="px-1 text-[11px] font-semibold text-slate-500">+{evs.length - max} mais</p>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  if (!now) return <Loading />;

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(range[0], i));

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <button className="btn-secondary px-3" onClick={() => move(-1)} aria-label="Anterior"><ChevronLeft className="h-4 w-4" /></button>
          <button className="btn-secondary" onClick={() => setCursor(new Date())}>Hoje</button>
          <button className="btn-secondary px-3" onClick={() => move(1)} aria-label="Próximo"><ChevronRight className="h-4 w-4" /></button>
          <h1 className="ml-2 text-lg font-bold first-letter:uppercase sm:text-xl">{title}</h1>
          {!events && <Spinner className="h-4 w-4 text-slate-400" />}
        </div>
        <div className="flex flex-wrap gap-2">
          {isStaff && (
            <select className="input w-auto py-2" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="Funcionário">
              <option value="">Todos os funcionários</option>
              {emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          )}
          <div className="flex rounded-xl bg-slate-200/70 p-1 text-sm font-semibold dark:bg-slate-800" role="tablist">
            {([['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']] as const).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 ${view === v ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>
            ))}
          </div>
          {isStaff && <Link href="/visitas/nova" className="btn-primary"><Plus className="h-4 w-4" /><span className="hidden sm:inline">Agendar</span></Link>}
        </div>
      </div>

      <div className="card overflow-hidden">
        {view === 'month' && <MonthView />}
        {view === 'week' && (isMobile ? <ListView days={weekDays} /> : <TimeGrid days={weekDays} />)}
        {view === 'day' && (isMobile ? <ListView days={[startOfDay(cursor)]} /> : <TimeGrid days={[startOfDay(cursor)]} />)}
      </div>

      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-400" aria-label="Legenda de cores">
        {(Object.keys(COLOR_GROUP_LABEL) as ColorGroup[]).map((g) => (
          <span key={g} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded" style={{ background: colors[g] }} />{COLOR_GROUP_LABEL[g]}</span>
        ))}
      </div>

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected ? `Visita #${selected.code}` : ''}
        footer={selected && <Link href={`/visitas/${selected.id}`} className="btn-primary"><ExternalLink className="h-4 w-4" />Abrir visita completa</Link>}>
        {selected && (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2"><StatusBadge status={selected.status} startAt={selected.startAt} /><PriorityBadge priority={selected.priority} /></div>
            <p className="text-lg font-bold">{selected.client.name}</p>
            <p className="text-slate-600 dark:text-slate-300">{selected.subject}</p>
            <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-slate-400" /><span className="inline-block first-letter:uppercase">{fmt(new Date(selected.startAt), "EEEE, dd/MM")}</span> · {fTime(selected.startAt)}–{fTime(selected.endAt)}</p>
            <p className="flex items-center gap-2"><User className="h-4 w-4 text-slate-400" />{selected.employee.name} · {selected.type}</p>
            <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{selected.address}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
