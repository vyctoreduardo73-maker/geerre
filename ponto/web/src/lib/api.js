// Cliente HTTP da API (cookies httpOnly + cabeçalho anti-CSRF)
let companyId = localStorage.getItem('ponto.company') || '';
export function setCompanyContext(id) {
  companyId = id || '';
  if (id) localStorage.setItem('ponto.company', id); else localStorage.removeItem('ponto.company');
}
export const getCompanyContext = () => companyId;

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `Erro ${status}`);
    this.status = status;
    this.code = body?.code;
    this.body = body;
  }
}

const listeners = new Set();
export const onUnauthorized = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export async function api(path, { method = 'GET', body, form, raw, signal } = {}) {
  if (!navigator.onLine && method !== 'GET') {
    throw new ApiError(0, { error: 'Sem conexão com a internet. A operação NÃO foi realizada.', code: 'OFFLINE' });
  }
  const headers = { 'X-Requested-With': 'ponto-web' };
  if (companyId) headers['X-Company-Id'] = companyId;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin', signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, { error: 'Falha de conexão com o servidor. A operação NÃO foi confirmada.', code: 'NETWORK' });
  }
  if (raw) {
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
    return res;
  }
  const data = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data?.code === 'UNAUTHENTICATED') listeners.forEach((fn) => fn());
    throw new ApiError(res.status, data);
  }
  return data;
}

/** Baixa arquivo autenticado (PDF/XLSX/CSV) */
export async function download(path, fallbackName = 'arquivo') {
  const res = await api(path, { raw: true });
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename="?([^";]+)"?/.exec(cd);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = m ? decodeURIComponent(m[1]) : fallbackName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** URL de blob para imagens autenticadas */
export async function blobUrl(path) {
  const res = await api(path, { raw: true });
  return URL.createObjectURL(await res.blob());
}

export const qs = (obj) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};
