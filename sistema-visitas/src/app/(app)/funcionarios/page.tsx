'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { startOfMonth, addMonths } from 'date-fns';
import { Phone, Briefcase, CalendarPlus, UserCog } from 'lucide-react';
import { api, qs } from '@/lib/client';
import { formatPhone } from '@/lib/validators';
import { ROLE_LABEL } from '@/lib/constants';
import { useApp } from '@/components/app-context';
import { EmptyState, Loading, PageHeader } from '@/components/ui';

type Emp = { id: string; name: string; phone: string | null; position: string | null; color: string; active: boolean; user: { email: string; role: string } | null; stats: Record<string, number> & { total: number } };

export default function Funcionarios() {
  const { colors, isAdmin } = useApp();
  const [list, setList] = useState<Emp[] | null>(null);
  useEffect(() => {
    const from = startOfMonth(new Date());
    api<Emp[]>('/api/employees' + qs({ stats: 1, from: from.toISOString(), to: addMonths(from, 1).toISOString() })).then(setList);
  }, []);
  if (!list) return <Loading />;
  return (
    <div>
      <PageHeader title="Funcionários" subtitle="Equipe que realiza visitas — números do mês atual." actions={isAdmin && <Link href="/usuarios" className="btn-secondary"><UserCog className="h-4 w-4" />Gerenciar usuários</Link>} />
      {!list.length ? <div className="card"><EmptyState icon={Briefcase} title="Nenhum funcionário ativo" /></div> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((e) => {
            const done = e.stats.COMPLETED ?? 0;
            const canc = e.stats.CANCELED ?? 0;
            const rate = e.stats.total - canc > 0 ? Math.round((done / (e.stats.total - canc)) * 100) : 0;
            return (
              <div key={e.id} className="card p-5">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 place-items-center rounded-full text-lg font-bold text-white" style={{ background: e.color }}>{e.name[0]}</div>
                  <div className="min-w-0"><p className="truncate font-semibold">{e.name}</p><p className="truncate text-sm text-slate-500">{e.position ?? (e.user ? ROLE_LABEL[e.user.role] : '')}</p></div>
                </div>
                {e.phone && <a href={`tel:${e.phone}`} className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><Phone className="h-4 w-4" />{formatPhone(e.phone)}</a>}
                <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
                  {[['Total', e.stats.total, '#475569'], ['Concl.', done, colors.COMPLETED], ['Pend.', (e.stats.SCHEDULED ?? 0) + (e.stats.CONFIRMED ?? 0) + (e.stats.RESCHEDULED ?? 0) + (e.stats.EN_ROUTE ?? 0) + (e.stats.IN_PROGRESS ?? 0), colors.SCHEDULED], ['Não real.', e.stats.NOT_DONE ?? 0, colors.CANCELED]].map(([l, v, c]) => (
                    <div key={l as string} className="rounded-xl bg-slate-50 py-2 dark:bg-slate-800/60"><dd className="text-lg font-bold tabular-nums" style={{ color: c as string }}>{v as number}</dd><dt className="text-[11px] text-slate-500">{l as string}</dt></div>
                  ))}
                </dl>
                <div className="mt-4">
                  <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Taxa de conclusão</span><span className="font-semibold tabular-nums">{rate}%</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full" style={{ width: `${rate}%`, background: colors.COMPLETED }} /></div>
                </div>
                <div className="mt-4 flex gap-2">
                  <Link href={`/visitas/nova?employeeId=${e.id}`} className="btn-secondary btn-sm flex-1"><CalendarPlus className="h-3.5 w-3.5" />Agendar</Link>
                  <Link href={`/relatorios?employeeId=${e.id}&type=productivity`} className="btn-secondary btn-sm flex-1">Relatório</Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
