'use client';
import { useEffect, useState } from 'react';
import { ShieldCheck, Search } from 'lucide-react';
import { api, qs } from '@/lib/client';
import { fDateTime } from '@/lib/dates';
import { EmptyState, Loading, PageHeader } from '@/components/ui';

type Log = { id: string; userName: string | null; action: string; entity: string; entityId: string | null; details: unknown; ip: string | null; createdAt: string };
const ENTITY: Record<string, string> = { Appointment: 'Visita', Client: 'Cliente', User: 'Usuário', Settings: 'Configurações', Attachment: 'Anexo', Company: 'Empresa' };
const ACTION: Record<string, string> = { LOGIN: 'Login', CREATE: 'Criação', UPDATE: 'Alteração', DELETE: 'Exclusão', DEACTIVATE: 'Desativação', UPLOAD: 'Envio de anexo', DUPLICATE: 'Duplicação', BACKUP_EXPORT: 'Backup exportado', PASSWORD_CHANGE: 'Troca de senha', REGISTER: 'Cadastro da empresa',
  VISIT_CONFIRM: 'Confirmação', VISIT_DEPART: 'Deslocamento', VISIT_START: 'Início de visita', VISIT_FINISH: 'Conclusão de visita', VISIT_NOT_DONE: 'Não realizada', VISIT_CANCEL: 'Cancelamento', VISIT_RESCHEDULE: 'Reagendamento', VISIT_REQUEST_RESCHEDULE: 'Solicitação de reagendamento', VISIT_NOTE: 'Ocorrência', VISIT_DUPLICATE: 'Duplicação' };

export default function Auditoria() {
  const [f, setF] = useState({ q: '', entity: '', page: 1 });
  const [data, setData] = useState<{ items: Log[]; pages: number; total: number } | null>(null);
  useEffect(() => { const t = setTimeout(() => api('/api/audit' + qs(f)).then(setData), 250); return () => clearTimeout(t); }, [f]);
  return (
    <div>
      <PageHeader title="Auditoria" subtitle="Registro permanente de acessos e alterações no sistema." />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input pl-9" placeholder="Buscar por usuário ou ação" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value, page: 1 })} /></div>
        <select className="input sm:w-56" value={f.entity} onChange={(e) => setF({ ...f, entity: e.target.value, page: 1 })}><option value="">Todos os registros</option>{Object.entries(ENTITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      {!data ? <Loading /> : !data.items.length ? <div className="card"><EmptyState icon={ShieldCheck} title="Nenhum registro" /></div> : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Data</th><th>Usuário</th><th>Ação</th><th>Registro</th><th>Detalhes</th><th>IP</th></tr></thead>
            <tbody>
              {data.items.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap tabular-nums">{fDateTime(l.createdAt)}</td>
                  <td>{l.userName ?? '—'}</td>
                  <td className="whitespace-nowrap font-medium">{ACTION[l.action] ?? l.action}</td>
                  <td>{ENTITY[l.entity] ?? l.entity}{l.entity === 'Appointment' && l.entityId ? <a href={`/visitas/${l.entityId}`} className="ml-1 text-brand-600 hover:underline">abrir</a> : null}</td>
                  <td className="max-w-xs truncate text-xs text-slate-500" title={l.details ? JSON.stringify(l.details) : ''}>{l.details ? JSON.stringify(l.details) : ''}</td>
                  <td className="text-xs text-slate-400">{l.ip ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-center gap-2 p-3">
            <button className="btn-secondary btn-sm" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>Anterior</button>
            <span className="text-sm text-slate-500">Página {f.page} de {data.pages} · {data.total} registros</span>
            <button className="btn-secondary btn-sm" disabled={f.page >= data.pages} onClick={() => setF({ ...f, page: f.page + 1 })}>Próxima</button>
          </div>
        </div>
      )}
    </div>
  );
}
