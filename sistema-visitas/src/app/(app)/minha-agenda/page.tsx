'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { addDays, startOfDay } from 'date-fns';
import { Play, Flag, StickyNote, Navigation, Phone, MapPin, Clock, CalendarDays, ChevronRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { api, qs, ClientError } from '@/lib/client';
import { fTime, fLong, fmt } from '@/lib/dates';
import { getPosition } from '@/lib/geo';
import { mapsLink } from '@/lib/validators';
import { useApp } from '@/components/app-context';
import { PushToggle } from '@/components/push-toggle';
import { OFFLINE_STATUS, cacheGet, cacheSet, fieldAction, isNetworkError, listQueue } from '@/lib/offline';
import { EmptyState, Loading, Spinner, StatusBadge, useToast } from '@/components/ui';

type Ev = { id: string; code: number; startAt: string; endAt: string; status: string; type: string; subject: string; address: string; client: { name: string; phone: string | null; whatsapp: string | null }; employee: { id: string; name: string; color: string } };
const OPEN = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED', 'EN_ROUTE'];

export default function MinhaAgenda() {
  const { me } = useApp();
  const toast = useToast();
  const [today, setToday] = useState<Ev[] | null>(null);
  const [next, setNext] = useState<Ev[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me?.user.employeeId) return;
    const key = `agenda:${me.user.id}`;
    let data: { today: Ev[]; next: Ev[] };
    try {
      const t0 = startOfDay(new Date());
      const base = { employeeId: me.user.employeeId };
      const [a, b] = await Promise.all([
        api<Ev[]>('/api/appointments' + qs({ ...base, from: t0.toISOString(), to: addDays(t0, 1).toISOString() })),
        api<Ev[]>('/api/appointments' + qs({ ...base, from: addDays(t0, 1).toISOString(), to: addDays(t0, 15).toISOString(), status: 'SCHEDULED,CONFIRMED,RESCHEDULED' })),
      ]);
      // inclui visitas atrasadas de dias anteriores ainda não iniciadas
      const late = await api<Ev[]>('/api/appointments' + qs({ ...base, status: 'LATE,EN_ROUTE,IN_PROGRESS', to: t0.toISOString() }));
      data = { today: [...late, ...a], next: b };
      cacheSet(key, data);
      setSavedAt(null);
    } catch (e) {
      const c = isNetworkError(e) ? cacheGet<{ today: Ev[]; next: Ev[] }>(key) : null;
      if (!c) { if (!isNetworkError(e)) toast('error', (e as Error).message); setToday((t) => t ?? []); return; }
      data = c.data;
      setSavedAt(c.at);
    }
    // aplica as ações feitas sem sinal que ainda estão na fila
    const q = await listQueue(me.user.id).catch(() => []);
    const st = new Map<string, string>();
    for (const i of q) if (OFFLINE_STATUS[i.action]) st.set(i.appointmentId, OFFLINE_STATUS[i.action]);
    const fix = (l: Ev[]) => l.map((e) => (st.has(e.id) ? { ...e, status: st.get(e.id)! } : e));
    setToday(fix(data.today));
    setNext(fix(data.next));
  }, [me, toast]);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener('offline-synced', load);
    window.addEventListener('offline-queue-change', load);
    return () => { clearInterval(t); window.removeEventListener('offline-synced', load); window.removeEventListener('offline-queue-change', load); };
  }, [load]);

  if (!me) return <Loading />;
  if (!me.user.employeeId) return <div className="card"><EmptyState title="Seu usuário não está cadastrado como funcionário" text="Peça ao administrador para ativar o perfil de funcionário." /></div>;
  if (!today) return <Loading />;

  const current = today.find((e) => e.status === 'IN_PROGRESS');
  const upcoming = today.filter((e) => OPEN.includes(e.status));
  const nextVisit = upcoming[0];
  const done = today.filter((e) => e.status === 'COMPLETED').length;

  const start = async (e: Ev) => {
    setBusy(e.id);
    toast('info', 'Obtendo localização GPS...');
    const geo = await getPosition();
    try {
      const r = await fieldAction({ userId: me!.user.id, appointmentId: e.id, action: 'start', payload: { geo }, label: `#${e.code} ${e.client.name} — Iniciar visita` });
      if (r === 'queued') toast('info', 'Sem conexão: início salvo no aparelho. Será enviado quando o sinal voltar.');
      else toast('success', geo ? 'Visita iniciada com localização registrada.' : 'Visita iniciada (sem GPS).');
      await load();
    } catch (err) { toast('error', (err as ClientError).message); }
    finally { setBusy(null); }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {savedAt && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200" data-testid="offline-agenda">Sem conexão: mostrando a agenda salva no aparelho em {fmt(new Date(savedAt), "dd/MM 'às' HH:mm")}.</p>}
      <PushToggle compact />
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm first-letter:uppercase text-slate-500">{fLong(new Date())}</p>
          <h1 className="text-2xl font-bold">Olá, {me.user.name.split(' ')[0]}!</h1>
          <p className="text-sm text-slate-500">{today.length} visita(s) hoje · {done} concluída(s)</p>
        </div>
        <button className="btn-ghost p-2" onClick={load} aria-label="Atualizar"><RefreshCw className="h-5 w-5" /></button>
      </div>

      {/* Ações rápidas com botões grandes */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button disabled={!nextVisit || !!current || !!busy} onClick={() => nextVisit && start(nextVisit)} className="btn-primary btn-lg h-20 flex-col gap-1 text-base">
          {busy ? <Spinner /> : <Play className="h-6 w-6" />}Iniciar visita
        </button>
        {current
          ? <Link href={`/visitas/${current.id}?acao=finalizar`} className="btn-success btn-lg h-20 flex-col gap-1 text-base"><Flag className="h-6 w-6" />Finalizar visita</Link>
          : <button disabled className="btn-success btn-lg h-20 flex-col gap-1 text-base"><Flag className="h-6 w-6" />Finalizar visita</button>}
        {(current ?? nextVisit)
          ? <Link href={`/visitas/${(current ?? nextVisit)!.id}?acao=ocorrencia`} className="btn-warning btn-lg h-20 flex-col gap-1 text-base"><StickyNote className="h-6 w-6" />Registrar ocorrência</Link>
          : <button disabled className="btn-warning btn-lg h-20 flex-col gap-1 text-base"><StickyNote className="h-6 w-6" />Registrar ocorrência</button>}
      </section>

      {current && (
        <section className="card border-amber-300 p-5 ring-2 ring-amber-300/40 dark:border-amber-700">
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-amber-600">Em andamento</p>
          <Link href={`/visitas/${current.id}`} className="text-lg font-bold">{current.client.name}</Link>
          <p className="text-sm text-slate-500">{current.subject}</p>
          <p className="mt-1 flex items-start gap-1 text-sm"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{current.address}</p>
        </section>
      )}

      {nextVisit && !current && (
        <section className="card p-5">
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-brand-600">Próxima visita</p>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Link href={`/visitas/${nextVisit.id}`} className="text-lg font-bold">{nextVisit.client.name}</Link>
              <p className="flex items-center gap-1 text-sm tabular-nums text-slate-600 dark:text-slate-300"><Clock className="h-4 w-4" />{fmt(new Date(nextVisit.startAt), 'dd/MM')} · {fTime(nextVisit.startAt)}–{fTime(nextVisit.endAt)} · {nextVisit.type}</p>
            </div>
            <StatusBadge status={nextVisit.status} startAt={nextVisit.startAt} size="sm" />
          </div>
          <p className="mt-2 flex items-start gap-1 text-sm"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{nextVisit.address}</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <a href={mapsLink(nextVisit.address)!} target="_blank" rel="noreferrer" className="btn-secondary btn-lg"><Navigation className="h-5 w-5" />Rota</a>
            {(nextVisit.client.phone || nextVisit.client.whatsapp)
              ? <a href={`tel:${nextVisit.client.phone || nextVisit.client.whatsapp}`} className="btn-secondary btn-lg"><Phone className="h-5 w-5" />Ligar</a>
              : <Link href={`/visitas/${nextVisit.id}`} className="btn-secondary btn-lg">Detalhes</Link>}
          </div>
        </section>
      )}

      <section className="card">
        <h2 className="flex items-center gap-2 border-b border-slate-100 px-5 py-4 font-semibold dark:border-slate-800"><CalendarDays className="h-4 w-4" />Minha agenda de hoje</h2>
        {today.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {today.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                <Link href={`/visitas/${e.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="w-12 shrink-0 text-center font-bold tabular-nums">{fTime(e.startAt)}</div>
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{e.client.name}</p><p className="truncate text-xs text-slate-500">{e.type} · {e.address}</p><div className="mt-1"><StatusBadge status={e.status} startAt={e.startAt} size="sm" /></div></div>
                </Link>
                {OPEN.includes(e.status) && !current
                  ? <button className="btn-primary px-3 py-3" disabled={!!busy} onClick={() => start(e)} aria-label={`Iniciar visita ${e.client.name}`}>{busy === e.id ? <Spinner className="h-5 w-5" /> : <Play className="h-5 w-5" />}</button>
                  : e.status === 'COMPLETED' ? <CheckCircle2 className="h-6 w-6 text-emerald-500" /> : <ChevronRight className="h-5 w-5 text-slate-300" />}
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={CalendarDays} title="Nenhuma visita hoje" />}
      </section>

      <section className="card">
        <h2 className="border-b border-slate-100 px-5 py-4 font-semibold dark:border-slate-800">Próximos agendamentos</h2>
        {next.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {next.map((e) => (
              <li key={e.id}><Link href={`/visitas/${e.id}`} className="flex items-center gap-3 px-4 py-3">
                <div className="w-14 shrink-0 text-center"><p className="text-xs first-letter:uppercase text-slate-500">{fmt(new Date(e.startAt), 'EEE dd/MM')}</p><p className="font-bold tabular-nums">{fTime(e.startAt)}</p></div>
                <div className="min-w-0 flex-1"><p className="truncate font-medium">{e.client.name}</p><p className="truncate text-xs text-slate-500">{e.type}</p></div>
                <ChevronRight className="h-5 w-5 text-slate-300" />
              </Link></li>
            ))}
          </ul>
        ) : <EmptyState title="Nenhum agendamento nos próximos 15 dias" />}
      </section>
    </div>
  );
}
