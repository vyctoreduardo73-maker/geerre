'use client';
// Uso em campo sem sinal: guarda as ações (e fotos) no aparelho e envia quando a conexão voltar.
// As ações são enviadas com o horário real em que aconteceram ("occurredAt").
import { api, ClientError } from './client';
import { compressImage } from './upload';

export type QueuedAction = {
  id: string;
  userId: string;
  appointmentId: string;
  label: string;
  action: string;
  payload: Record<string, unknown>;
  occurredAt: string;
  files: File[];
};
export type FailedAction = { label: string; appointmentId: string; error: string; at: string };

const DB = 'visitas-offline';
const STORE = 'queue';
export const QUEUE_EVENT = 'offline-queue-change';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(r.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}
const changed = () => window.dispatchEvent(new Event(QUEUE_EVENT));

/** Sem resposta do servidor (sem sinal, servidor fora do ar), em vez de um erro de validação */
export function isNetworkError(e: unknown) {
  return !(e instanceof ClientError);
}

export async function listQueue(userId?: string): Promise<QueuedAction[]> {
  const all = await tx<QueuedAction[]>('readonly', (s) => s.getAll() as IDBRequest<QueuedAction[]>);
  return all.filter((q) => !userId || q.userId === userId).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
}

export async function enqueue(item: Omit<QueuedAction, 'id' | 'occurredAt' | 'files'> & { files?: File[] }) {
  const files: File[] = [];
  for (const f of item.files ?? []) files.push(await compressImage(f));
  const q: QueuedAction = { ...item, files, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, occurredAt: new Date().toISOString() };
  await tx('readwrite', (s) => s.put(q));
  changed();
  return q;
}

const FAILED_KEY = 'sv-offline-failed';
export function failedActions(): FailedAction[] {
  try { return JSON.parse(localStorage.getItem(FAILED_KEY) ?? '[]'); } catch { return []; }
}
export function clearFailed() { localStorage.removeItem(FAILED_KEY); changed(); }

let flushing: Promise<{ sent: number; failed: number }> | null = null;

/** Envia a fila na ordem em que as ações aconteceram. Para ao primeiro erro de rede. */
export function flushQueue(userId: string) {
  if (!flushing) flushing = doFlush(userId).finally(() => { flushing = null; });
  return flushing;
}
async function doFlush(userId: string) {
  let sent = 0, failed = 0;
  for (const q of await listQueue(userId)) {
    try {
      if (q.files.length) {
        const form = new FormData();
        for (const f of q.files) form.append('files', f);
        await api(`/api/appointments/${q.appointmentId}/attachments`, { form });
        // fotos já enviadas: não reenviar se a ação falhar depois
        await tx('readwrite', (s) => s.put({ ...q, files: [] }));
      }
      await api(`/api/appointments/${q.appointmentId}/action`, { body: { action: q.action, ...q.payload, occurredAt: q.occurredAt } });
      sent++;
    } catch (e) {
      if (isNetworkError(e) || (e as ClientError).status === 401 || (e as ClientError).status >= 500) break;
      // O servidor recusou (ex.: o gestor cancelou a visita nesse meio tempo): registra e segue
      failed++;
      const list = [{ label: q.label, appointmentId: q.appointmentId, error: (e as Error).message, at: new Date().toISOString() }, ...failedActions()].slice(0, 20);
      localStorage.setItem(FAILED_KEY, JSON.stringify(list));
    }
    await tx('readwrite', (s) => s.delete(q.id));
    changed();
  }
  return { sent, failed };
}

// --- Últimos dados recebidos, para abrir as telas sem sinal ---
const CACHE_PREFIX = 'sv-cache:';
export function cacheSet(key: string, data: unknown) {
  try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: new Date().toISOString(), data })); } catch { /* armazenamento cheio */ }
}
export function cacheGet<T>(key: string): { at: string; data: T } | null {
  try { const v = localStorage.getItem(CACHE_PREFIX + key); return v ? JSON.parse(v) : null; } catch { return null; }
}
/** Limpa dados guardados no aparelho (ao sair da conta) */
export async function clearOfflineData() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(CACHE_PREFIX) || k === FAILED_KEY) localStorage.removeItem(k);
  if ('caches' in window) await caches.delete('visitas-pages').catch(() => {});
}

/** Status que a visita terá depois da ação (para mostrar na tela enquanto não sincroniza) */
export const OFFLINE_STATUS: Record<string, string> = {
  confirm: 'CONFIRMED', depart: 'EN_ROUTE', start: 'IN_PROGRESS', finish: 'COMPLETED', not_done: 'NOT_DONE',
};

/**
 * Executa uma ação de campo. Sem sinal (ou com ações anteriores desta visita ainda na fila),
 * guarda no aparelho para enviar depois. Erros de validação do servidor continuam sendo lançados.
 */
export async function fieldAction(o: { userId: string; appointmentId: string; action: string; label: string; payload?: Record<string, unknown>; files?: File[] }): Promise<'sent' | 'queued'> {
  const payload = o.payload ?? {};
  let files = o.files ?? [];
  const pending = (await listQueue(o.userId).catch(() => [])).some((q) => q.appointmentId === o.appointmentId);
  if (!pending && navigator.onLine !== false) {
    try {
      if (files.length) {
        const { uploadFiles } = await import('./upload');
        await uploadFiles(o.appointmentId, files);
        files = [];
      }
      await api(`/api/appointments/${o.appointmentId}/action`, { body: { action: o.action, ...payload } });
      return 'sent';
    } catch (e) {
      if (!isNetworkError(e)) throw e;
    }
  }
  await enqueue({ userId: o.userId, appointmentId: o.appointmentId, action: o.action, label: o.label, payload, files });
  return 'queued';
}
