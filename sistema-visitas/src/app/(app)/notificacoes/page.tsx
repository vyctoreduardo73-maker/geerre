'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, CalendarPlus, Pencil, XCircle, AlarmClock, AlertTriangle, CheckCircle2, Repeat, Ban, Play } from 'lucide-react';
import { api } from '@/lib/client';
import { relative, fDateTime } from '@/lib/dates';
import { useApp } from '@/components/app-context';
import { EmptyState, Loading, PageHeader } from '@/components/ui';
import { PushToggle } from '@/components/push-toggle';

type N = { id: string; type: string; title: string; message: string; readAt: string | null; createdAt: string; appointmentId: string | null; emailStatus: string | null; whatsappStatus: string | null };
const ICON: Record<string, [React.ElementType, string]> = {
  NEW: [CalendarPlus, '#2563eb'], UPDATED: [Pencil, '#7c3aed'], RESCHEDULED: [Repeat, '#7c3aed'], CANCELED: [XCircle, '#dc2626'], REMINDER: [AlarmClock, '#0891b2'],
  LATE: [AlertTriangle, '#f97316'], COMPLETED: [CheckCircle2, '#16a34a'], NOT_DONE: [Ban, '#9f1239'], RESCHEDULE_REQUEST: [Repeat, '#d97706'], STARTED: [Play, '#ca8a04'],
};

export default function Notificacoes() {
  const { refresh } = useApp();
  const [items, setItems] = useState<N[] | null>(null);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const load = () => api<{ items: N[] }>(`/api/notifications?limit=100${onlyUnread ? '&unread=1' : ''}`).then((r) => setItems(r.items));
  useEffect(() => { load(); }, [onlyUnread]); // eslint-disable-line react-hooks/exhaustive-deps
  const markAll = async () => { await api('/api/notifications', { body: { all: true } }); await load(); refresh(); };
  const open = async (n: N) => { if (!n.readAt) { await api('/api/notifications', { body: { ids: [n.id] } }); refresh(); } };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Notificações" actions={<>
        <label className="btn-ghost cursor-pointer"><input type="checkbox" className="accent-brand-600" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} />Somente não lidas</label>
        <button className="btn-secondary" onClick={markAll}><CheckCheck className="h-4 w-4" />Marcar todas como lidas</button>
      </>} />
      <PushToggle />
      {!items ? <Loading /> : !items.length ? <div className="card"><EmptyState icon={Bell} title="Nenhuma notificação" /></div> : (
        <ul className="card divide-y divide-slate-100 overflow-hidden dark:divide-slate-800">
          {items.map((n) => {
            const [Icon, color] = ICON[n.type] ?? [Bell, '#64748b'];
            const body = (
              <div className={`flex gap-3 px-4 py-3.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/50 ${n.readAt ? '' : 'bg-brand-50/50 dark:bg-brand-950/20'}`}>
                <div className="mt-0.5 rounded-xl p-2" style={{ background: color + '1a', color }}><Icon className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2"><p className={`text-sm ${n.readAt ? 'font-medium' : 'font-bold'}`}>{n.title}</p><span className="shrink-0 text-xs text-slate-400" title={fDateTime(n.createdAt)}>{relative(n.createdAt)}</span></div>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{n.message}</p>
                  {(n.emailStatus === 'SENT' || n.whatsappStatus === 'SENT') && <p className="mt-0.5 text-[11px] text-slate-400">Enviado por {[n.emailStatus === 'SENT' && 'e-mail', n.whatsappStatus === 'SENT' && 'WhatsApp'].filter(Boolean).join(' e ')}</p>}
                </div>
                {!n.readAt && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand-600" />}
              </div>
            );
            return <li key={n.id}>{n.appointmentId ? <Link href={`/visitas/${n.appointmentId}`} onClick={() => open(n)}>{body}</Link> : <button className="w-full text-left" onClick={() => open(n)}>{body}</button>}</li>;
          })}
        </ul>
      )}
    </div>
  );
}
