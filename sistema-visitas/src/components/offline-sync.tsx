'use client';
// Faixa que mostra a situação da conexão e envia as ações guardadas quando o sinal volta
import { useCallback, useEffect, useState } from 'react';
import { CloudOff, RefreshCw, AlertTriangle, X } from 'lucide-react';
import { useApp } from './app-context';
import { useToast } from './ui';
import { QUEUE_EVENT, clearFailed, failedActions, flushQueue, listQueue, type FailedAction } from '@/lib/offline';

export function OfflineSync() {
  const { me } = useApp();
  const toast = useToast();
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState<FailedAction[]>([]);
  const [syncing, setSyncing] = useState(false);
  const userId = me?.user.id;

  const refreshCount = useCallback(async () => {
    if (!userId) return;
    setPending((await listQueue(userId).catch(() => [])).length);
    setFailed(failedActions());
  }, [userId]);

  const sync = useCallback(async () => {
    if (!userId || !navigator.onLine) return;
    const n = (await listQueue(userId).catch(() => [])).length;
    if (!n) return;
    setSyncing(true);
    try {
      const r = await flushQueue(userId);
      if (r.sent) {
        toast('success', r.sent === 1 ? '1 ação feita sem sinal foi enviada.' : `${r.sent} ações feitas sem sinal foram enviadas.`);
        window.dispatchEvent(new Event('offline-synced'));
      }
      if (r.failed) toast('error', 'Algumas ações não foram aceitas pelo servidor. Veja o aviso no topo.');
    } finally { setSyncing(false); refreshCount(); }
  }, [userId, toast, refreshCount]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => { setOnline(true); sync(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener(QUEUE_EVENT, refreshCount);
    refreshCount();
    sync();
    // tenta de novo de tempos em tempos (o evento "online" nem sempre dispara no celular)
    const t = setInterval(sync, 30_000);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener(QUEUE_EVENT, refreshCount); clearInterval(t); };
  }, [sync, refreshCount]);

  if (online && !pending && !failed.length) return null;
  return (
    <div className="mb-4 space-y-2 no-print" data-testid="offline-banner">
      {(!online || pending > 0) && (
        <div className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm ${online ? 'bg-sky-50 text-sky-800 dark:bg-sky-500/10 dark:text-sky-200' : 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200'}`}>
          {online ? <RefreshCw className={`h-5 w-5 shrink-0 ${syncing ? 'animate-spin' : ''}`} /> : <CloudOff className="h-5 w-5 shrink-0" />}
          <p className="flex-1">
            {!online && <strong>Sem conexão. </strong>}
            {pending > 0
              ? `${pending} ${pending === 1 ? 'ação aguardando' : 'ações aguardando'} envio${online ? '.' : ' — serão enviadas automaticamente quando o sinal voltar.'}`
              : 'Você pode continuar registrando as visitas; tudo será enviado quando o sinal voltar.'}
          </p>
          {online && pending > 0 && <button className="btn-secondary px-3 py-1.5 text-xs" onClick={sync} disabled={syncing}>Enviar agora</button>}
        </div>
      )}
      {failed.length > 0 && (
        <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="flex-1">
              <p className="font-semibold">Ações feitas sem sinal que o servidor recusou:</p>
              <ul className="mt-1 list-disc pl-5">
                {failed.map((f, i) => <li key={i}><a className="underline" href={`/visitas/${f.appointmentId}`}>{f.label}</a>: {f.error}</li>)}
              </ul>
            </div>
            <button className="btn-ghost p-1" aria-label="Dispensar" onClick={() => { clearFailed(); setFailed([]); }}><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
