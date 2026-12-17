// Busca as coordenadas de um endereço (OpenStreetMap/Nominatim por padrão).
// Feito pelo servidor para respeitar a política de uso do serviço (identificação e limite de chamadas).
import { route, rateLimit, clientIp } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';

const cache = new Map<string, { lat: number; lon: number; label: string } | null>();

export const GET = route(async (req) => {
  const u = await requireUser(['ADMIN', 'MANAGER']);
  rateLimit(`geo:${u.companyId}:${clientIp(req)}`, 30, 60_000);
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 300);
  if (q.length < 5) throw new ApiError(400, 'Preencha o endereço (rua, número e cidade) antes de localizar.');
  if (cache.has(q)) {
    const c = cache.get(q);
    if (!c) throw new ApiError(404, 'Endereço não encontrado no mapa. Confira os dados ou use a localização atual.');
    return c;
  }
  const base = process.env.GEOCODER_URL || 'https://nominatim.openstreetmap.org/search';
  let data: Array<{ lat: string; lon: string; display_name: string }>;
  try {
    const res = await fetch(`${base}?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': process.env.GEOCODER_USER_AGENT || 'AgendaDeVisitas/1.0', 'Accept-Language': 'pt-BR' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch {
    throw new ApiError(503, 'Serviço de mapas indisponível no momento. Informe a latitude/longitude manualmente ou use a localização atual.');
  }
  const r = data[0] ? { lat: Number(Number(data[0].lat).toFixed(6)), lon: Number(Number(data[0].lon).toFixed(6)), label: data[0].display_name } : null;
  if (cache.size > 500) cache.clear();
  cache.set(q, r);
  if (!r) throw new ApiError(404, 'Endereço não encontrado no mapa. Confira os dados ou use a localização atual.');
  return r;
});
