'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { addDays, startOfDay } from 'date-fns';
import { Plus, Search, ClipboardList, Filter, MapPin } from 'lucide-react';
import { api, qs } from '@/lib/client';
import { combine, fDate, fTime, toDateInput } from '@/lib/dates';
import { STATUS_LABEL, STATUSES } from '@/lib/constants';
import { useApp } from '@/components/app-context';
import { EmptyState, Loading, PageHeader, PriorityBadge, StatusBadge } from '@/components/ui';

type Row = { id: string; code: number; startAt: string; endAt: string; status: string; type: string; subject: string; priority: string; address: string; rescheduleRequestedAt: string | null; client: { name: string; city: string | null }; employee: { name: string; color: string } };

export function VisitList() {
  const sp = useSearchParams();
  const { isStaff, me } = useApp();
  const [f, setF] = useState({
    q: '', status: sp.get('status') ?? '', employeeId: '', type: '',
    from: sp.get('status') ? '' : toDateInput(addDays(startOfDay(new Date()), -30)), to: sp.get('status') ? '' : toDateInput(addDays(new Date(), 60)),
  });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [emps, setEmps] = useState<{ id: string; name: string }[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  useEffect(() => { if (isStaff) api('/api/employees?all=1').then(setEmps); }, [isStaff]);
  useEffect(() => {
    const t = setTimeout(() => {
      api<Row[]>('/api/appointments' + qs({
        q: f.q, status: f.status, employeeId: f.employeeId, type: f.type, order: 'desc',
        from: f.from ? combine(f.from, '00:00').toISOString() : undefined,
        to: f.to ? addDays(combine(f.to, '00:00'), 1).toISOString() : undefined,
      })).then(setRows);
    }, 250);
    return () => clearTimeout(t);
  }, [f]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const statusOptions = [...STATUSES.map((s) => ({ v: s, l: STATUS_LABEL[s] })), { v: 'LATE', l: 'Atrasada' }];

  return (
    <div>
      <PageHeader title={isStaff ? 'Visitas' : 'Minhas visitas'} subtitle={rows ? `${rows.length} visita(s) encontrada(s)` : undefined}
        actions={isStaff && <Link href="/visitas/nova" className="btn-primary"><Plus className="h-4 w-4" />Agendar visita</Link>} />
      <div className="card mb-4 p-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Buscar por cliente, assunto, endereço ou nº" value={f.q} onChange={set('q')} aria-label="Buscar" />
          </div>
          <button className="btn-secondary md:hidden" onClick={() => setShowFilters((x) => !x)} aria-label="Filtros"><Filter className="h-4 w-4" /></button>
        </div>
        <div className={`mt-3 grid gap-3 sm:grid-cols-2 md:grid-cols-5 ${showFilters ? '' : 'hidden md:grid'}`}>
          <select className="input" value={f.status} onChange={set('status')} aria-label="Status">
            <option value="">Todos os status</option>
            {statusOptions.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
            {f.status.includes(',') && <option value={f.status}>Pendentes</option>}
          </select>
          {isStaff && <select className="input" value={f.employeeId} onChange={set('employeeId')} aria-label="Funcionário"><option value="">Todos os funcionários</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}
          <select className="input" value={f.type} onChange={set('type')} aria-label="Tipo"><option value="">Todos os tipos</option>{me?.company.visitTypes.map((t) => <option key={t}>{t}</option>)}</select>
          <input type="date" className="input" value={f.from} onChange={set('from')} aria-label="Data inicial" />
          <input type="date" className="input" value={f.to} onChange={set('to')} aria-label="Data final" />
        </div>
      </div>

      {!rows ? <Loading /> : !rows.length ? (
        <div className="card"><EmptyState icon={ClipboardList} title="Nenhuma visita encontrada" text="Ajuste os filtros ou agende uma nova visita." /></div>
      ) : (
        <>
          <div className="card hidden overflow-x-auto md:block">
            <table className="table-base">
              <thead><tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Tipo / assunto</th><th>Responsável</th><th>Prioridade</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="cursor-pointer" onClick={() => (window.location.href = `/visitas/${r.id}`)}>
                    <td className="text-slate-400">#{r.code}</td>
                    <td className="whitespace-nowrap tabular-nums"><Link href={`/visitas/${r.id}`} className="font-medium">{fDate(r.startAt)}</Link><p className="text-xs text-slate-500">{fTime(r.startAt)}–{fTime(r.endAt)}</p></td>
                    <td><p className="font-medium">{r.client.name}</p>{r.client.city && <p className="text-xs text-slate-500">{r.client.city}</p>}</td>
                    <td><p>{r.type}</p><p className="max-w-56 truncate text-xs text-slate-500">{r.subject}</p></td>
                    <td><span className="flex items-center gap-2 whitespace-nowrap"><span className="h-2 w-2 rounded-full" style={{ background: r.employee.color }} />{r.employee.name}</span></td>
                    <td><PriorityBadge priority={r.priority} /></td>
                    <td><StatusBadge status={r.status} startAt={r.startAt} />{r.rescheduleRequestedAt && <p className="mt-1 text-[11px] font-semibold text-amber-600">reagendamento solicitado</p>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/visitas/${r.id}`} className="card flex gap-3 p-4">
                  <span className="w-1 shrink-0 rounded-full" style={{ background: r.employee.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold">{r.client.name}</p>
                      <StatusBadge status={r.status} startAt={r.startAt} size="sm" />
                    </div>
                    <p className="text-sm tabular-nums text-slate-600 dark:text-slate-300">{fDate(r.startAt)} · {fTime(r.startAt)}–{fTime(r.endAt)}</p>
                    <p className="truncate text-sm text-slate-500">{r.type} · {r.employee.name}</p>
                    <p className="mt-1 flex items-center gap-1 truncate text-xs text-slate-400"><MapPin className="h-3 w-3 shrink-0" />{r.address}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
