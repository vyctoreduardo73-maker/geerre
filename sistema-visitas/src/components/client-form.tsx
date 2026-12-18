'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save, Search, MapPinned, LocateFixed } from 'lucide-react';
import { getPosition } from '@/lib/geo';
import { api, ClientError } from '@/lib/client';
import { Field, Spinner, useToast } from './ui';
import { UF } from '@/lib/constants';
import { formatCEP, formatDocument, formatPhone, onlyDigits } from '@/lib/validators';

export type ClientData = Record<string, string | number | null | undefined> & { id?: string };
const EMPTY: ClientData = { name: '', document: '', contactName: '', phone: '', whatsapp: '', email: '', zipCode: '', state: '', city: '', district: '', street: '', number: '', complement: '', reference: '', notes: '', latitude: '', longitude: '' };

// Máscaras simples enquanto digita
const maskDoc = (v: string) => {
  const d = onlyDigits(v).slice(0, 14);
  const p = d.length > 11 ? [2, 3, 3, 4, 2] : [3, 3, 3, 2];
  const seps = d.length > 11 ? ['.', '.', '/', '-'] : ['.', '.', '-'];
  let out = '', pos = 0;
  p.forEach((n, i) => { const part = d.slice(pos, pos + n); if (part) out += (i ? seps[i - 1] : '') + part; pos += n; });
  return out;
};
const maskPhone = (v: string) => { const d = onlyDigits(v).slice(0, 11); if (d.length <= 2) return d; if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`; if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`; return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`; };
const maskCep = (v: string) => { const d = onlyDigits(v).slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };

export function ClientForm({ initial, onSaved, onCancel }: { initial?: ClientData; onSaved?: (c: { id: string; name: string }) => void; onCancel?: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<ClientData>(() => {
    const base = { ...EMPTY, ...(initial ?? {}) };
    for (const k of Object.keys(base)) if (base[k] == null) base[k] = '';
    base.document = base.document ? formatDocument(String(base.document)) : '';
    base.phone = base.phone ? formatPhone(String(base.phone)) : '';
    base.whatsapp = base.whatsapp ? formatPhone(String(base.whatsapp)) : '';
    base.zipCode = base.zipCode ? formatCEP(String(base.zipCode)) : '';
    return base;
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [cepBusy, setCepBusy] = useState(false);
  const set = (k: string, mask?: (v: string) => string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: mask ? mask(e.target.value) : e.target.value }));
  const v = (k: string) => String(f[k] ?? '');

  const lookupCep = async () => {
    const cep = onlyDigits(v('zipCode'));
    if (cep.length !== 8) return;
    setCepBusy(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`).then((r) => r.json());
      if (r.erro) { setErr((e) => ({ ...e, zipCode: 'CEP não encontrado.' })); return; }
      setErr((e) => ({ ...e, zipCode: '' }));
      setF((s) => ({ ...s, state: r.uf || s.state, city: r.localidade || s.city, district: r.bairro || s.district, street: r.logradouro || s.street }));
    } catch { /* sem internet: preenchimento manual */ } finally { setCepBusy(false); }
  };

  // Coordenadas a partir do endereço, ou da posição atual do aparelho (quando estiver no cliente)
  const [geoBusy, setGeoBusy] = useState<'' | 'addr' | 'gps'>('');
  const [geoMsg, setGeoMsg] = useState('');
  const geocode = async () => {
    const q = [v('street') && `${v('street')}${v('number') ? ', ' + v('number') : ''}`, v('district'), v('city'), v('state'), onlyDigits(v('zipCode')).length === 8 ? formatCEP(v('zipCode')) : ''].filter(Boolean).join(', ');
    if (!v('city') || !v('street')) { setGeoMsg('Preencha ao menos rua e cidade.'); return; }
    setGeoBusy('addr'); setGeoMsg('');
    try {
      const r = await api<{ lat: number; lon: number; label: string }>(`/api/geocode?q=${encodeURIComponent(q)}`);
      setF((s) => ({ ...s, latitude: String(r.lat), longitude: String(r.lon) }));
      setGeoMsg(`Localizado: ${r.label}`);
    } catch (e) { setGeoMsg((e as Error).message); } finally { setGeoBusy(''); }
  };
  const useGps = async () => {
    setGeoBusy('gps'); setGeoMsg('');
    const g = await getPosition(10000);
    setGeoBusy('');
    if (!g) { setGeoMsg('Não foi possível obter a localização. Verifique a permissão de GPS.'); return; }
    setF((s) => ({ ...s, latitude: g.latitude.toFixed(6), longitude: g.longitude.toFixed(6) }));
    setGeoMsg(`Localização atual registrada (precisão de ~${Math.round(g.accuracy ?? 0)} m).`);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // pode estar dentro de um modal sobre outro formulário
    setBusy(true); setErr({});
    const payload = { ...f, latitude: f.latitude === '' ? null : f.latitude, longitude: f.longitude === '' ? null : f.longitude };
    try {
      const saved = await api<{ id: string; name: string }>(initial?.id ? `/api/clients/${initial.id}` : '/api/clients', { method: initial?.id ? 'PUT' : 'POST', body: payload });
      toast('success', initial?.id ? 'Cliente atualizado.' : 'Cliente cadastrado.');
      if (onSaved) onSaved(saved); else router.push(`/clientes/${saved.id}`);
    } catch (e) {
      if (e instanceof ClientError) { setErr(e.fields ?? {}); toast('error', e.message); }
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Identificação</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome ou razão social" required error={err.name} className="sm:col-span-2"><input className="input" value={v('name')} onChange={set('name')} required /></Field>
          <Field label="CPF ou CNPJ" error={err.document}><input className="input" inputMode="numeric" value={v('document')} onChange={set('document', maskDoc)} placeholder="000.000.000-00" /></Field>
          <Field label="Nome do responsável" error={err.contactName}><input className="input" value={v('contactName')} onChange={set('contactName')} /></Field>
        </div>
      </section>
      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Contato</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Telefone" error={err.phone}><input className="input" type="tel" inputMode="tel" value={v('phone')} onChange={set('phone', maskPhone)} placeholder="(00) 00000-0000" /></Field>
          <Field label="WhatsApp" error={err.whatsapp}><input className="input" type="tel" inputMode="tel" value={v('whatsapp')} onChange={set('whatsapp', maskPhone)} placeholder="(00) 00000-0000" /></Field>
          <Field label="E-mail" error={err.email}><input className="input" type="email" value={v('email')} onChange={set('email')} /></Field>
        </div>
      </section>
      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Endereço</h2>
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="CEP" error={err.zipCode} className="sm:col-span-2" hint="Preenche o endereço automaticamente">
            <div className="flex gap-2">
              <input className="input" inputMode="numeric" value={v('zipCode')} onChange={set('zipCode', maskCep)} onBlur={lookupCep} placeholder="00000-000" />
              <button type="button" className="btn-secondary px-3" onClick={lookupCep} aria-label="Buscar CEP">{cepBusy ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />}</button>
            </div>
          </Field>
          <Field label="Estado" error={err.state} className="sm:col-span-1">
            <select className="input" value={v('state')} onChange={set('state')}><option value="">UF</option>{UF.map((u) => <option key={u}>{u}</option>)}</select>
          </Field>
          <Field label="Cidade" error={err.city} className="sm:col-span-3"><input className="input" value={v('city')} onChange={set('city')} /></Field>
          <Field label="Bairro" error={err.district} className="sm:col-span-2"><input className="input" value={v('district')} onChange={set('district')} /></Field>
          <Field label="Rua" error={err.street} className="sm:col-span-3"><input className="input" value={v('street')} onChange={set('street')} /></Field>
          <Field label="Número" error={err.number} className="sm:col-span-1"><input className="input" value={v('number')} onChange={set('number')} /></Field>
          <Field label="Complemento" error={err.complement} className="sm:col-span-3"><input className="input" value={v('complement')} onChange={set('complement')} /></Field>
          <Field label="Referência do endereço" error={err.reference} className="sm:col-span-3"><input className="input" value={v('reference')} onChange={set('reference')} /></Field>
          <Field label="Latitude (opcional)" error={err.latitude} className="sm:col-span-3"><input className="input" inputMode="decimal" value={v('latitude')} onChange={set('latitude')} placeholder="-6.0679" /></Field>
          <Field label="Longitude (opcional)" error={err.longitude} className="sm:col-span-3"><input className="input" inputMode="decimal" value={v('longitude')} onChange={set('longitude')} placeholder="-49.9022" /></Field>
          <div className="flex flex-col gap-2 sm:col-span-6 sm:flex-row sm:items-center">
            <button type="button" className="btn-secondary" onClick={geocode} disabled={!!geoBusy}>{geoBusy === 'addr' ? <Spinner className="h-4 w-4" /> : <MapPinned className="h-4 w-4" />}Localizar endereço no mapa</button>
            <button type="button" className="btn-secondary" onClick={useGps} disabled={!!geoBusy}>{geoBusy === 'gps' ? <Spinner className="h-4 w-4" /> : <LocateFixed className="h-4 w-4" />}Usar minha localização atual</button>
            {geoMsg && <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="geo-msg">{geoMsg}</p>}
          </div>
        </div>
      </section>
      <section className="card p-5">
        <Field label="Observações" error={err.notes}><textarea className="input min-h-24" value={v('notes')} onChange={set('notes')} /></Field>
      </section>
      <div className="sticky bottom-20 z-10 flex justify-end gap-2 lg:bottom-4">
        <button type="button" className="btn-secondary" onClick={() => (onCancel ? onCancel() : router.back())}>Cancelar</button>
        <button className="btn-primary shadow-lg" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Salvar cliente</button>
      </div>
    </form>
  );
}
