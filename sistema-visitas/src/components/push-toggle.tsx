'use client';
// Ativa/desativa as notificações push neste aparelho
import { useEffect, useState } from 'react';
import { BellRing, BellOff } from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { Spinner, useToast } from './ui';

type Info = { enabled: boolean; publicKey: string | null; devices: number };

function keyToBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
}

export function PushToggle({ compact = false }: { compact?: boolean }) {
  const toast = useToast();
  const [info, setInfo] = useState<Info | null>(null);
  const [supported, setSupported] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setSupported(ok);
    if (!ok) return;
    setPermission(Notification.permission);
    api<Info>('/api/push').then(setInfo).catch(() => {});
    navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setSubscribed(!!s)).catch(() => {});
  }, []);

  if (!info?.enabled || !info.publicKey) return null; // servidor sem chaves VAPID
  if (compact && (subscribed || permission === 'denied' || !supported)) return null;

  const enable = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') { toast('error', 'Permissão negada. Libere as notificações nas configurações do navegador.'); return; }
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(info.publicKey!) }));
      await api('/api/push', { body: sub.toJSON() });
      await api('/api/push', { body: { test: true } });
      setSubscribed(true);
      toast('success', 'Notificações ativadas neste aparelho.');
    } catch (e) {
      toast('error', e instanceof ClientError ? e.message : 'Não foi possível ativar as notificações neste navegador.');
    } finally { setBusy(false); }
  };
  const disable = async () => {
    setBusy(true);
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) { await api('/api/push', { method: 'DELETE', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
      setSubscribed(false);
      toast('success', 'Notificações desativadas neste aparelho.');
    } catch (e) { toast('error', (e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="card mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center" data-testid="push-toggle">
      <div className="rounded-xl bg-brand-50 p-2.5 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 self-start">{subscribed ? <BellRing className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}</div>
      <div className="flex-1 text-sm">
        <p className="font-semibold">Notificações no celular</p>
        <p className="text-slate-500 dark:text-slate-400">
          {!supported ? 'Este navegador não aceita notificações. No iPhone, adicione o app à tela de início primeiro.'
            : permission === 'denied' ? 'As notificações estão bloqueadas nas configurações do navegador.'
            : subscribed ? 'Ativadas neste aparelho: você recebe avisos de visitas e lembretes mesmo com o app fechado.'
            : 'Receba avisos de novas visitas, alterações e lembretes mesmo com o app fechado.'}
        </p>
      </div>
      {supported && permission !== 'denied' && (
        subscribed
          ? <button className="btn-secondary" disabled={busy} onClick={disable}>{busy && <Spinner />}Desativar</button>
          : <button className="btn-primary" disabled={busy} onClick={enable}>{busy && <Spinner />}Ativar notificações</button>
      )}
    </div>
  );
}
