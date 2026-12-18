'use client';
// Chamada à API pelo navegador, com tratamento de erros padronizado
export class ClientError extends Error {
  constructor(message: string, public status: number, public fields?: Record<string, string>) { super(message); }
}

export async function api<T = any>(url: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    headers: opts.form ? undefined : opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    cache: 'no-store',
  });
  if (res.status === 401 && typeof window !== 'undefined' && !url.includes('/api/auth/login')) {
    window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname);
    throw new ClientError('Sessão expirada.', 401);
  }
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('application/json') ? await res.json() : null;
  if (!res.ok) throw new ClientError(data?.error ?? 'Falha na comunicação com o servidor.', res.status, data?.fields ?? data?.details?.fields);
  return data as T;
}

export function qs(params: Record<string, string | number | undefined | null | boolean>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}
