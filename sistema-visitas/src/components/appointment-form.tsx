'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { addDays, addMinutes, startOfDay } from 'date-fns';
import { Save, Paperclip, X, CheckCircle2, XCircle, Users } from 'lucide-react';
import { api, ClientError, qs } from '@/lib/client';
import { combine, fTime, toDateInput, toTimeInput } from '@/lib/dates';
import { PRIORITIES, PRIORITY_LABEL } from '@/lib/constants';
import { clientAddress } from '@/lib/validators';
import { ACCEPT, uploadFiles } from '@/lib/upload';
import { useApp } from './app-context';
import { Field, Spinner, useToast } from './ui';
import { ClientPicker, type PickedClient } from './client-picker';

type Employee = { id: string; name: string; color: string; position: string | null };
type Avail = { id: string; name: string; color: string; free: boolean | null; busy: { id: string; code: number; startAt: string; endAt: string; client: string }[] };

export type AppointmentInitial = {
  id?: string; client?: PickedClient | null; employeeId?: string; startAt?: string; endAt?: string; type?: string; address?: string; subject?: string;
  description?: string | null; priority?: string; notes?: string | null;
};

export function AppointmentForm({ initial }: { initial?: AppointmentInitial }) {
  const router = useRouter();
  const toast = useToast();
  const { me } = useApp();
  const duration = me?.company.defaultDuration ?? 60;
  const editing = !!initial?.id;

  const start0 = initial?.startAt ? new Date(initial.startAt) : (() => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d; })();
  const end0 = initial?.endAt ? new Date(initial.endAt) : addMinutes(start0, duration);

  const [client, setClient] = useState<PickedClient | null>(initial?.client ?? null);
  const [f, setF] = useState({
    employeeId: initial?.employeeId ?? '',
    date: toDateInput(start0), start: toTimeInput(start0), end: toTimeInput(end0),
    type: initial?.type ?? '', address: initial?.address ?? (initial?.client ? clientAddress(initial.client) : ''), subject: initial?.subject ?? '',
    description: initial?.description ?? '', priority: initial?.priority ?? 'NORMAL', notes: initial?.notes ?? '',
  });
  const [files, setFiles] = useState<File[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [avail, setAvail] = useState<Avail[] | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  useEffect(() => { api<Employee[]>('/api/employees').then(setEmployees); }, []);
  useEffect(() => { if (!f.type && me?.company.visitTypes?.length) setF((s) => ({ ...s, type: me.company.visitTypes[0] })); }, [me, f.type]);

  const startAt = useMemo(() => (f.date && f.start ? combine(f.date, f.start) : null), [f.date, f.start]);
  const endAt = useMemo(() => (f.date && f.end ? combine(f.date, f.end) : null), [f.date, f.end]);

  // Disponibilidade dos funcionários no dia escolhido
  useEffect(() => {
    if (!f.date) return;
    const day = startOfDay(combine(f.date, '00:00'));
    const valid = startAt && endAt && endAt > startAt;
    const t = setTimeout(() => {
      api<Avail[]>('/api/availability' + qs({ dayStart: day.toISOString(), dayEnd: addDays(day, 1).toISOString(), start: valid ? startAt!.toISOString() : undefined, end: valid ? endAt!.toISOString() : undefined, ignore: initial?.id }))
        .then(setAvail).catch(() => setAvail(null));
    }, 200);
    return () => clearTimeout(t);
  }, [f.date, startAt, endAt, initial?.id]);

  const onPickClient = (c: PickedClient) => {
    setClient(c);
    const addr = clientAddress(c);
    if (addr && (!f.address || !editing)) setF((s) => ({ ...s, address: addr }));
  };
  const onStartChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setF((s) => {
      // mantém a duração ao mudar o início
      const prevDur = s.start && s.end ? (combine(s.date, s.end).getTime() - combine(s.date, s.start).getTime()) / 60000 : duration;
      const newEnd = v ? toTimeInput(addMinutes(combine(s.date, v), prevDur > 0 ? prevDur : duration)) : s.end;
      return { ...s, start: v, end: newEnd };
    });
  };

  const selected = avail?.find((a) => a.id === f.employeeId);
  const conflict = selected?.free === false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!client) local.clientId = 'Selecione o cliente.';
    if (!f.employeeId) local.employeeId = 'Selecione o responsável.';
    if (!startAt || !endAt) local.startAt = 'Informe data e horários.';
    else if (endAt <= startAt) local.endAt = 'O término deve ser depois do início.';
    if (Object.keys(local).length) { setErr(local); toast('error', 'Verifique os campos destacados.'); return; }
    setBusy(true); setErr({});
    try {
      const payload = { clientId: client!.id, employeeId: f.employeeId, startAt: startAt!.toISOString(), endAt: endAt!.toISOString(), type: f.type, address: f.address, subject: f.subject, description: f.description, priority: f.priority, notes: f.notes };
      const saved = await api<{ id: string }>(editing ? `/api/appointments/${initial!.id}` : '/api/appointments', { method: editing ? 'PUT' : 'POST', body: payload });
      if (files.length) {
        try { await uploadFiles(saved.id, files); } catch (e) { toast('error', 'Visita salva, mas houve erro ao enviar anexos: ' + (e as Error).message); }
      }
      toast('success', editing ? 'Agendamento atualizado.' : 'Visita agendada com sucesso.');
      router.push(`/visitas/${saved.id}`);
    } catch (e) {
      if (e instanceof ClientError) { setErr(e.fields ?? {}); toast('error', e.message); }
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-3" noValidate>
      <div className="space-y-6 lg:col-span-2">
        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">Cliente e local</h2>
          <Field label="Cliente" required error={err.clientId}><ClientPicker value={client} onChange={onPickClient} error={err.clientId} /></Field>
          <Field label="Endereço da visita" required error={err.address} hint="Preenchido com o endereço do cliente; altere se a visita for em outro local.">
            <input className={`input ${err.address ? 'input-error' : ''}`} value={f.address} onChange={set('address')} />
          </Field>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 font-semibold">Data e responsável</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Data da visita" required error={err.startAt}><input type="date" className="input" value={f.date} onChange={set('date')} /></Field>
            <Field label="Início" required><input type="time" className="input" value={f.start} onChange={onStartChange} step={300} /></Field>
            <Field label="Término previsto" required error={err.endAt}><input type="time" className={`input ${err.endAt ? 'input-error' : ''}`} value={f.end} onChange={set('end')} step={300} /></Field>
            <Field label="Responsável pela visita" required error={err.employeeId} className="sm:col-span-3">
              <select className={`input ${err.employeeId ? 'input-error' : ''}`} value={f.employeeId} onChange={set('employeeId')}>
                <option value="">Selecione o funcionário</option>
                {employees.map((e) => {
                  const a = avail?.find((x) => x.id === e.id);
                  return <option key={e.id} value={e.id}>{e.name}{e.position ? ` — ${e.position}` : ''}{a?.free === false ? ' (ocupado neste horário)' : a?.free ? ' (disponível)' : ''}</option>;
                })}
              </select>
            </Field>
          </div>
          {conflict && (
            <div className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300" role="alert">
              <b>Conflito de horário:</b> {selected!.name} já tem visita neste período. Escolha outro horário ou funcionário.
            </div>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-4 font-semibold">Detalhes</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo de visita" required error={err.type}>
              <select className="input" value={f.type} onChange={set('type')}>
                {(me?.company.visitTypes ?? []).map((t) => <option key={t}>{t}</option>)}
                {f.type && !me?.company.visitTypes.includes(f.type) && <option>{f.type}</option>}
              </select>
            </Field>
            <Field label="Prioridade">
              <select className="input" value={f.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select>
            </Field>
            <Field label="Assunto ou motivo" required error={err.subject} className="sm:col-span-2"><input className={`input ${err.subject ? 'input-error' : ''}`} value={f.subject} onChange={set('subject')} maxLength={200} /></Field>
            <Field label="Descrição detalhada" error={err.description} className="sm:col-span-2"><textarea className="input min-h-28" value={f.description} onChange={set('description')} /></Field>
            <Field label="Observações" error={err.notes} className="sm:col-span-2"><textarea className="input min-h-20" value={f.notes} onChange={set('notes')} /></Field>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-3 font-semibold">Anexos e fotos</h2>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-sm text-slate-500 transition hover:border-brand-400 hover:text-brand-600 dark:border-slate-700">
            <Paperclip className="h-4 w-4" /> Selecionar arquivos (fotos, PDF, documentos — até 10 MB cada)
            <input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => { setFiles((s) => [...s, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
          {files.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {files.map((file, i) => (
                <li key={i} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
                  <span className="truncate">{file.name} <span className="text-slate-400">({Math.round(file.size / 1024)} KB)</span></span>
                  <button type="button" className="text-slate-400 hover:text-red-600" onClick={() => setFiles((s) => s.filter((_, j) => j !== i))} aria-label="Remover arquivo"><X className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Disponibilidade */}
      <aside className="space-y-4">
        <section className="card p-5 lg:sticky lg:top-6">
          <h2 className="mb-1 flex items-center gap-2 font-semibold"><Users className="h-4 w-4" />Disponibilidade da equipe</h2>
          <p className="mb-4 text-xs text-slate-500">Agenda do dia selecionado. Clique para escolher o responsável.</p>
          {!avail ? <Spinner /> : (
            <ul className="space-y-2">
              {avail.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => setF((s) => ({ ...s, employeeId: a.id }))}
                    className={`w-full rounded-xl border p-3 text-left text-sm transition ${f.employeeId === a.id ? 'border-brand-500 ring-2 ring-brand-500/20' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-medium"><span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />{a.name}</span>
                      {a.free === true && <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />Livre</span>}
                      {a.free === false && <span className="flex items-center gap-1 text-xs font-semibold text-red-600"><XCircle className="h-3.5 w-3.5" />Ocupado</span>}
                    </div>
                    {a.busy.length > 0 ? (
                      <ul className="mt-2 space-y-0.5 text-xs text-slate-500">
                        {a.busy.map((b) => <li key={b.id} className="truncate tabular-nums">{fTime(b.startAt)}–{fTime(b.endAt)} · {b.client}</li>)}
                      </ul>
                    ) : <p className="mt-1 text-xs text-slate-400">Sem visitas neste dia</p>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>

      <div className="sticky bottom-20 z-10 flex justify-end gap-2 lg:bottom-4 lg:col-span-3">
        <button type="button" className="btn-secondary" onClick={() => router.back()}>Cancelar</button>
        <button className="btn-primary shadow-lg" disabled={busy || conflict}>{busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}{editing ? 'Salvar alterações' : 'Agendar visita'}</button>
      </div>
    </form>
  );
}
