'use client';
import { useEffect, useState } from 'react';
import { Save, Plus, X, Download, Upload, Mail, MessageCircle } from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { COLOR_GROUP_LABEL, DEFAULT_COLORS, WEEKDAYS, type ColorGroup } from '@/lib/constants';
import { formatPhone } from '@/lib/validators';
import { useApp } from '@/components/app-context';
import { Field, Loading, PageHeader, Spinner, useToast } from '@/components/ui';

type S = { name: string; document: string; logo: string | null; phone: string; whatsapp: string; email: string; address: string; openTime: string; closeTime: string; workDays: number[]; defaultDuration: number; visitTypes: string[]; statusColors: Record<string, string>; reminderOffsets: number[]; notifyEmail: boolean; notifyWhatsapp: boolean; timezone: string };
const TIMEZONES = [
  ['America/Sao_Paulo', 'Brasília (SP, RJ, MG, PA, GO, Sul, Nordeste...)'], ['America/Manaus', 'Amazonas (Manaus)'], ['America/Cuiaba', 'Mato Grosso (Cuiabá)'],
  ['America/Campo_Grande', 'Mato Grosso do Sul'], ['America/Porto_Velho', 'Rondônia'], ['America/Boa_Vista', 'Roraima'], ['America/Rio_Branco', 'Acre'],
  ['America/Noronha', 'Fernando de Noronha'], ['America/Belem', 'Pará (Belém)'], ['America/Fortaleza', 'Fortaleza'], ['America/Recife', 'Recife'], ['America/Bahia', 'Bahia'],
];
const REMINDER_PRESETS = [{ v: 1440, l: '24 horas antes' }, { v: 120, l: '2 horas antes' }, { v: 60, l: '1 hora antes' }, { v: 30, l: '30 minutos antes' }, { v: 15, l: '15 minutos antes' }];

export default function Configuracoes() {
  const { refresh } = useApp();
  const toast = useToast();
  const [s, setS] = useState<S | null>(null);
  const [channels, setChannels] = useState({ email: false, whatsapp: false });
  const [newType, setNewType] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ company: any; channels: typeof channels }>('/api/settings').then(({ company: c, channels }) => {
      setChannels(channels);
      setS({ ...c, document: c.document ?? '', phone: c.phone ? formatPhone(c.phone) : '', whatsapp: c.whatsapp ? formatPhone(c.whatsapp) : '', email: c.email ?? '', address: c.address ?? '', statusColors: { ...DEFAULT_COLORS, ...c.statusColors } });
    });
  }, []);
  if (!s) return <Loading />;
  const set = <K extends keyof S>(k: K, v: S[K]) => setS({ ...s, [k]: v });

  const onLogo = (file?: File) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const max = 256, sc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * sc; c.height = img.height * sc;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      set('logo', c.toDataURL('image/png'));
    };
    img.src = URL.createObjectURL(file);
  };
  const save = async () => {
    setBusy(true); setErr({});
    try { await api('/api/settings', { method: 'PUT', body: s }); toast('success', 'Configurações salvas.'); refresh(); }
    catch (e) { if (e instanceof ClientError) { setErr(e.fields ?? {}); toast('error', e.message); } }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Configurações" subtitle="Dados da empresa, agenda, tipos de visita, cores e lembretes." actions={<button className="btn-primary" onClick={save} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Salvar</button>} />

      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Empresa</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-center gap-4 sm:col-span-2">
            <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">{s.logo ? <img src={s.logo} alt="Logotipo" className="h-full w-full object-contain" /> : <span className="text-xs text-slate-400">Logo</span>}</div>
            <div className="flex gap-2">
              <label className="btn-secondary cursor-pointer"><Upload className="h-4 w-4" />Enviar logotipo<input type="file" accept="image/*" className="sr-only" onChange={(e) => onLogo(e.target.files?.[0])} /></label>
              {s.logo && <button className="btn-ghost" onClick={() => set('logo', null)}>Remover</button>}
            </div>
          </div>
          <Field label="Nome da empresa" required error={err.name}><input className="input" value={s.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="CNPJ" error={err.document}><input className="input" value={s.document} onChange={(e) => set('document', e.target.value)} /></Field>
          <Field label="Telefone" error={err.phone}><input className="input" value={s.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="WhatsApp" error={err.whatsapp}><input className="input" value={s.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} /></Field>
          <Field label="E-mail" error={err.email}><input className="input" value={s.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Endereço" error={err.address}><input className="input" value={s.address} onChange={(e) => set('address', e.target.value)} /></Field>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Funcionamento e agenda</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Abre às"><input type="time" className="input" value={s.openTime} onChange={(e) => set('openTime', e.target.value)} /></Field>
          <Field label="Fecha às"><input type="time" className="input" value={s.closeTime} onChange={(e) => set('closeTime', e.target.value)} /></Field>
          <Field label="Duração padrão da visita (min)" error={err.defaultDuration}><input type="number" min={10} step={5} className="input" value={s.defaultDuration} onChange={(e) => set('defaultDuration', Number(e.target.value))} /></Field>
          <Field label="Fuso horário da empresa" error={err.timezone} className="sm:col-span-3" hint="Usado nos lembretes, e-mails, WhatsApp e notificações. As telas mostram o horário do aparelho de cada usuário.">
            <select className="input" value={s.timezone} onChange={(e) => set('timezone', e.target.value)}>
              {TIMEZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              {!TIMEZONES.some(([v]) => v === s.timezone) && <option value={s.timezone}>{s.timezone}</option>}
            </select>
          </Field>
        </div>
        <p className="label mt-4">Dias de atendimento</p>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d, i) => (
            <button key={d} type="button" onClick={() => set('workDays', s.workDays.includes(i) ? s.workDays.filter((x) => x !== i) : [...s.workDays, i].sort())}
              className={`rounded-xl border px-3 py-2 text-sm font-medium ${s.workDays.includes(i) ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300' : 'border-slate-200 text-slate-500 dark:border-slate-700'}`}>{d}</button>
          ))}
        </div>
        {err.workDays && <p className="mt-1 text-xs text-red-600">{err.workDays}</p>}
      </section>

      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Tipos de visita</h2>
        <div className="flex flex-wrap gap-2">
          {s.visitTypes.map((t) => (
            <span key={t} className="chip bg-slate-100 py-1.5 pl-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200">{t}
              <button onClick={() => set('visitTypes', s.visitTypes.filter((x) => x !== t))} aria-label={`Remover ${t}`} className="text-slate-400 hover:text-red-600"><X className="h-3.5 w-3.5" /></button></span>
          ))}
        </div>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newType.trim() && !s.visitTypes.includes(newType.trim())) set('visitTypes', [...s.visitTypes, newType.trim()]); setNewType(''); }}>
          <input className="input" placeholder="Novo tipo de visita" value={newType} onChange={(e) => setNewType(e.target.value)} />
          <button className="btn-secondary"><Plus className="h-4 w-4" />Adicionar</button>
        </form>
        {err.visitTypes && <p className="mt-1 text-xs text-red-600">{err.visitTypes}</p>}
      </section>

      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Cores dos status</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(COLOR_GROUP_LABEL) as ColorGroup[]).map((g) => (
            <label key={g} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
              <input type="color" className="h-9 w-12 cursor-pointer rounded border-0 bg-transparent" value={s.statusColors[g]} onChange={(e) => set('statusColors', { ...s.statusColors, [g]: e.target.value })} />
              {COLOR_GROUP_LABEL[g]}
            </label>
          ))}
        </div>
        <button className="btn-ghost btn-sm mt-3" onClick={() => set('statusColors', { ...DEFAULT_COLORS })}>Restaurar cores padrão</button>
      </section>

      <section className="card p-5">
        <h2 className="mb-1 font-semibold">Lembretes e notificações</h2>
        <p className="mb-4 text-sm text-slate-500">Lembretes automáticos enviados ao funcionário responsável antes de cada visita.</p>
        <div className="flex flex-wrap gap-2">
          {REMINDER_PRESETS.map((r) => (
            <label key={r.v} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${s.reminderOffsets.includes(r.v) ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300' : 'border-slate-200 dark:border-slate-700'}`}>
              <input type="checkbox" className="accent-brand-600" checked={s.reminderOffsets.includes(r.v)} onChange={(e) => set('reminderOffsets', e.target.checked ? [...s.reminderOffsets, r.v] : s.reminderOffsets.filter((x) => x !== r.v))} />{r.l}
            </label>
          ))}
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-brand-600" checked={s.notifyEmail} onChange={(e) => set('notifyEmail', e.target.checked)} />
            <span><span className="flex items-center gap-1 font-semibold"><Mail className="h-4 w-4" />Enviar por e-mail</span><span className={`text-xs ${channels.email ? 'text-emerald-600' : 'text-amber-600'}`}>{channels.email ? 'Servidor de e-mail configurado' : 'Configure SMTP_* no servidor para ativar'}</span></span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-brand-600" checked={s.notifyWhatsapp} onChange={(e) => set('notifyWhatsapp', e.target.checked)} />
            <span><span className="flex items-center gap-1 font-semibold"><MessageCircle className="h-4 w-4" />Enviar por WhatsApp</span><span className={`text-xs ${channels.whatsapp ? 'text-emerald-600' : 'text-amber-600'}`}>{channels.whatsapp ? 'WhatsApp Cloud API configurada' : 'Configure WHATSAPP_* no servidor para ativar'}</span></span>
          </label>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-1 font-semibold">Backup</h2>
        <p className="mb-4 text-sm text-slate-500">Baixe uma cópia completa dos dados da empresa (JSON). Para backup completo do banco, use o script <code>scripts/backup.sh</code> no servidor.</p>
        <a href="/api/backup" className="btn-secondary"><Download className="h-4 w-4" />Exportar dados</a>
      </section>

      <div className="flex justify-end"><button className="btn-primary" onClick={save} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Salvar configurações</button></div>
    </div>
  );
}
