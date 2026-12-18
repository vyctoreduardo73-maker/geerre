'use client';
import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addMinutes } from 'date-fns';
import {
  CalendarClock, MapPin, Navigation, Phone, MessageCircle, User, Pencil, Copy, XCircle, Repeat, Trash2, CheckCircle2, Play, Car, Flag, Ban,
  Paperclip, FileText, Download, History, Camera, AlertTriangle, StickyNote, ArrowLeft, MapPinned, ThumbsUp,
} from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { fDateTime, fTime, fLong, toDateInput, toTimeInput, combine, fDate } from '@/lib/dates';
import { getPosition } from '@/lib/geo';
import { ACCEPT, uploadFiles } from '@/lib/upload';
import { OFFLINE_STATUS, cacheGet, cacheSet, fieldAction, isNetworkError, listQueue } from '@/lib/offline';
import { RESULT_LABEL, STATUS_LABEL, type Status } from '@/lib/constants';
import { clientAddress, formatPhone, mapsLink, whatsappLink } from '@/lib/validators';
import { useApp } from '@/components/app-context';
import { ConfirmButton, EmptyState, Field, Loading, Modal, PriorityBadge, Spinner, StatusBadge, useToast } from '@/components/ui';

type Att = { id: string; uploadedById: string | null; fileName: string; mimeType: string; size: number; stage: string; createdAt: string; uploadedBy: { name: string } | null };
type Hist = { id: string; userName: string; action: string; fromStatus: Status | null; toStatus: Status | null; details: Record<string, unknown> | null; createdAt: string };
type Appt = {
  id: string; code: number; status: Status; startAt: string; endAt: string; type: string; address: string; subject: string; description: string | null; priority: string; notes: string | null;
  rescheduleRequestedAt: string | null; rescheduleReason: string | null; createdAt: string;
  client: Record<string, any>; employee: { id: string; name: string; phone: string | null; color: string }; createdBy: { name: string } | null;
  execution: { confirmedAt: string | null; departedAt: string | null; startedAt: string | null; startedByName: string | null; startLatitude: number | null; startLongitude: number | null; startAccuracy: number | null; finishedAt: string | null; report: string | null; observations: string | null; result: string | null; needsReturn: boolean; returnNotes: string | null; notDoneReason: string | null } | null;
  history: Hist[]; attachments: Att[];
};

type ModalKind = null | 'finish' | 'not_done' | 'cancel' | 'reschedule' | 'request_reschedule' | 'duplicate' | 'note';
const OPEN: Status[] = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'];

export default function VisitaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me, isStaff, isAdmin } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [a, setA] = useState<Appt | null>(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<ModalKind>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [queued, setQueued] = useState(0);
  // Sem sinal: mostra a última versão salva no aparelho, com as ações ainda na fila aplicadas
  const applyQueue = useCallback(async (x: Appt) => {
    const q = me ? (await listQueue(me.user.id).catch(() => [])).filter((i) => i.appointmentId === id) : [];
    setQueued(q.length);
    let st = x.status;
    for (const i of q) if (OFFLINE_STATUS[i.action]) st = OFFLINE_STATUS[i.action] as Status;
    return st === x.status ? x : { ...x, status: st };
  }, [id, me]);
  const load = useCallback(async () => {
    try {
      const x = await api<Appt>(`/api/appointments/${id}`);
      cacheSet(`appt:${id}`, x);
      setSavedAt(null);
      setA(await applyQueue(x));
    } catch (e) {
      const c = isNetworkError(e) ? cacheGet<Appt>(`appt:${id}`) : null;
      if (c) { setSavedAt(c.at); setA(await applyQueue(c.data)); }
      else setError(isNetworkError(e) ? 'Sem conexão e esta visita ainda não foi aberta neste aparelho.' : (e as Error).message);
    }
  }, [id, applyQueue]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener('offline-synced', load);
    window.addEventListener('offline-queue-change', load);
    return () => { window.removeEventListener('offline-synced', load); window.removeEventListener('offline-queue-change', load); };
  }, [load]);
  // Atalhos vindos da tela "Minha agenda": ?acao=finalizar | ocorrencia
  const sp = useSearchParams();
  useEffect(() => {
    const acao = sp.get('acao');
    if (!a || !acao) return;
    if (acao === 'finalizar' && a.status === 'IN_PROGRESS') setModal('finish');
    if (acao === 'ocorrencia') setModal('note');
    router.replace(`/visitas/${id}`);
  }, [a, sp, id, router]);

  if (error) return <div className="card"><EmptyState icon={AlertTriangle} title={error} action={<Link href="/visitas" className="btn-secondary">Voltar</Link>} /></div>;
  if (!a || !me) return <Loading />;

  const isOwner = me.user.employeeId === a.employee.id;
  const canAct = isOwner || isStaff;
  const s = a.status;
  const address = a.address || clientAddress(a.client);
  const maps = mapsLink(address, a.client.latitude, a.client.longitude);
  const wa = whatsappLink(a.client.whatsapp || a.client.phone, `Olá! Aqui é ${me.user.name}, sobre a visita agendada para ${fDateTime(a.startAt)}.`);

  const FIELD: Record<string, string> = { confirm: 'Confirmar presença', depart: 'A caminho', start: 'Iniciar visita', finish: 'Finalizar visita', not_done: 'Não realizada', note: 'Ocorrência' };
  const act = async (action: string, extra: Record<string, unknown> = {}, ok = 'Atualizado.', files: File[] = []) => {
    setBusy(action);
    try {
      if (FIELD[action]) {
        const r = await fieldAction({ userId: me.user.id, appointmentId: id, action, payload: extra, files, label: `#${a.code} ${a.client.name} — ${FIELD[action]}` });
        toast(r === 'sent' ? 'success' : 'info', r === 'sent' ? ok : 'Sem conexão: ação salva no aparelho. Será enviada quando o sinal voltar.');
        setModal(null);
        await load();
        return true;
      }
      const r = await api<{ id?: string }>(`/api/appointments/${id}/action`, { body: { action, ...extra } });
      toast('success', ok);
      setModal(null);
      if (action === 'duplicate' && r.id) { router.push(`/visitas/${r.id}`); return true; }
      await load();
      return true;
    } catch (e) {
      toast('error', (e as ClientError).message);
      return false;
    } finally { setBusy(null); }
  };

  const start = async () => {
    setBusy('start');
    toast('info', 'Obtendo localização GPS...');
    const geo = await getPosition();
    if (!geo) toast('info', 'Localização não autorizada ou indisponível. A visita será iniciada sem GPS.');
    setBusy(null);
    await act('start', { geo }, 'Visita iniciada!');
  };

  const remove = async () => {
    try { await api(`/api/appointments/${id}`, { method: 'DELETE' }); toast('success', 'Agendamento excluído.'); router.replace('/visitas'); }
    catch (e) { toast('error', (e as ClientError).message); }
  };

  // Botões principais (grandes no celular)
  const primary: React.ReactNode[] = [];
  if (canAct && (s === 'SCHEDULED' || s === 'RESCHEDULED')) primary.push(<button key="c" className="btn-secondary btn-lg" disabled={!!busy} onClick={() => act('confirm', {}, 'Presença confirmada.')}>{busy === 'confirm' ? <Spinner /> : <ThumbsUp className="h-5 w-5" />}Confirmar presença</button>);
  if (canAct && OPEN.includes(s)) primary.push(<button key="d" className="btn-secondary btn-lg" disabled={!!busy} onClick={() => act('depart', {}, 'Deslocamento registrado.')}>{busy === 'depart' ? <Spinner /> : <Car className="h-5 w-5" />}A caminho</button>);
  if (canAct && (OPEN.includes(s) || s === 'EN_ROUTE')) primary.push(<button key="s" className="btn-primary btn-lg" disabled={!!busy} onClick={start}>{busy === 'start' ? <Spinner /> : <Play className="h-5 w-5" />}Iniciar visita</button>);
  if (canAct && s === 'IN_PROGRESS') primary.push(<button key="f" className="btn-success btn-lg" onClick={() => setModal('finish')}><Flag className="h-5 w-5" />Finalizar visita</button>);

  const secondary: React.ReactNode[] = [];
  if (canAct && [...OPEN, 'EN_ROUTE', 'IN_PROGRESS'].includes(s)) secondary.push(<button key="n" className="btn-secondary" onClick={() => setModal('not_done')}><Ban className="h-4 w-4" />Não realizada</button>);
  if (canAct) secondary.push(<button key="o" className="btn-secondary" onClick={() => setModal('note')}><StickyNote className="h-4 w-4" />Registrar ocorrência</button>);
  if (!isStaff && isOwner && [...OPEN, 'EN_ROUTE'].includes(s)) secondary.push(<button key="rr" className="btn-secondary" onClick={() => setModal('request_reschedule')}><Repeat className="h-4 w-4" />Solicitar reagendamento</button>);
  if (isStaff && [...OPEN, 'EN_ROUTE', 'NOT_DONE', 'CANCELED'].includes(s)) secondary.push(<button key="r" className="btn-secondary" onClick={() => setModal('reschedule')}><Repeat className="h-4 w-4" />Reagendar</button>);
  if (isStaff && [...OPEN, 'EN_ROUTE', 'IN_PROGRESS'].includes(s)) secondary.push(<Link key="e" href={`/visitas/${id}/editar`} className="btn-secondary"><Pencil className="h-4 w-4" />Editar</Link>);
  if (isStaff) secondary.push(<button key="dup" className="btn-secondary" onClick={() => setModal('duplicate')}><Copy className="h-4 w-4" />Duplicar</button>);
  if (isStaff && [...OPEN, 'EN_ROUTE', 'NOT_DONE'].includes(s)) secondary.push(<button key="x" className="btn-secondary text-red-600 dark:text-red-400" onClick={() => setModal('cancel')}><XCircle className="h-4 w-4" />Cancelar visita</button>);
  if (isAdmin && s !== 'COMPLETED' && !a.execution?.startedAt) secondary.push(<ConfirmButton key="del" className="btn-ghost text-red-600" danger title="Excluir agendamento" message="A exclusão é definitiva e ficará registrada na auditoria. Prefira cancelar para manter o histórico." confirmText="Excluir" onConfirm={remove}><Trash2 className="h-4 w-4" />Excluir</ConfirmButton>);

  const ex = a.execution;
  return (
    <div className="space-y-6">
      {(savedAt || queued > 0) && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200" data-testid="offline-visit">
          {savedAt && <>Mostrando os dados salvos no aparelho em {fDateTime(savedAt)}. </>}
          {queued > 0 && <>{queued} {queued === 1 ? 'ação desta visita aguarda' : 'ações desta visita aguardam'} envio.</>}
        </p>
      )}
      <div>
        <button onClick={() => router.back()} className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"><ArrowLeft className="h-4 w-4" />Voltar</button>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-slate-400">#{a.code}</span><StatusBadge status={s} startAt={a.startAt} /><PriorityBadge priority={a.priority} /></div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{a.client.name}</h1>
            <p className="text-slate-500">{a.subject}</p>
          </div>
        </div>
      </div>

      {a.rescheduleRequestedAt && (
        <div className="flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          <Repeat className="mt-0.5 h-4 w-4 shrink-0" /><div><b>Reagendamento solicitado</b> em {fDateTime(a.rescheduleRequestedAt)}. Motivo: {a.rescheduleReason}</div>
        </div>
      )}

      {(primary.length > 0 || secondary.length > 0) && (
        <section className="card p-4 no-print">
          {primary.length > 0 && <div className="grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap">{primary}</div>}
          {secondary.length > 0 && <div className={`flex flex-wrap gap-2 ${primary.length ? 'mt-3 border-t border-slate-100 pt-3 dark:border-slate-800' : ''}`}>{secondary}</div>}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card p-5">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div className="flex gap-3"><CalendarClock className="mt-0.5 h-5 w-5 text-slate-400" /><div><dt className="text-xs text-slate-500">Data e horário</dt><dd className="font-medium first-letter:uppercase">{fLong(a.startAt)}</dd><dd className="tabular-nums">{fTime(a.startAt)} às {fTime(a.endAt)}</dd></div></div>
              <div className="flex gap-3"><User className="mt-0.5 h-5 w-5 text-slate-400" /><div><dt className="text-xs text-slate-500">Responsável</dt><dd className="flex items-center gap-2 font-medium"><span className="h-2.5 w-2.5 rounded-full" style={{ background: a.employee.color }} />{a.employee.name}</dd></div></div>
              <div className="flex gap-3"><FileText className="mt-0.5 h-5 w-5 text-slate-400" /><div><dt className="text-xs text-slate-500">Tipo de visita</dt><dd className="font-medium">{a.type}</dd></div></div>
              <div className="flex gap-3 sm:col-span-2"><MapPin className="mt-0.5 h-5 w-5 text-slate-400" /><div><dt className="text-xs text-slate-500">Endereço</dt><dd className="font-medium">{address}</dd>{a.client.reference && <dd className="text-slate-500">Ref.: {a.client.reference}</dd>}</div></div>
            </dl>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {maps && <a href={maps} target="_blank" rel="noreferrer" className="btn-primary"><Navigation className="h-4 w-4" />Abrir no Google Maps</a>}
              {(a.client.phone || a.client.whatsapp) && <a href={`tel:${a.client.phone || a.client.whatsapp}`} className="btn-secondary"><Phone className="h-4 w-4" />Ligar</a>}
              {wa && <a href={wa} target="_blank" rel="noreferrer" className="btn bg-[#25d366] text-white hover:bg-[#1fb457]"><MessageCircle className="h-4 w-4" />WhatsApp</a>}
              <Link href={`/clientes/${a.client.id}`} className="btn-secondary"><User className="h-4 w-4" />Ficha do cliente</Link>
            </div>
            {(a.description || a.notes) && (
              <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-sm dark:border-slate-800">
                {a.description && <div><p className="text-xs font-semibold uppercase text-slate-500">Descrição</p><p className="whitespace-pre-wrap">{a.description}</p></div>}
                {a.notes && <div><p className="text-xs font-semibold uppercase text-slate-500">Observações</p><p className="whitespace-pre-wrap">{a.notes}</p></div>}
              </div>
            )}
          </section>

          {ex && (ex.startedAt || ex.finishedAt || ex.notDoneReason || ex.confirmedAt) && (
            <section className="card p-5">
              <h2 className="mb-4 font-semibold">Execução da visita</h2>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {ex.confirmedAt && <Info label="Presença confirmada" value={fDateTime(ex.confirmedAt)} />}
                {ex.departedAt && <Info label="Saiu para a visita" value={fDateTime(ex.departedAt)} />}
                {ex.startedAt && <Info label="Início registrado" value={`${fDateTime(ex.startedAt)}${ex.startedByName ? ` por ${ex.startedByName}` : ''}`} />}
                {ex.startedAt && <Info label="Localização GPS no início" value={ex.startLatitude != null
                  ? <a className="inline-flex items-center gap-1 text-brand-600 hover:underline" target="_blank" rel="noreferrer" href={mapsLink(null, ex.startLatitude, ex.startLongitude)!}><MapPinned className="h-4 w-4" />{ex.startLatitude.toFixed(5)}, {ex.startLongitude!.toFixed(5)}{ex.startAccuracy ? ` (±${Math.round(ex.startAccuracy)} m)` : ''}</a>
                  : 'Não autorizada'} />}
                {ex.finishedAt && <Info label="Conclusão" value={fDateTime(ex.finishedAt)} />}
                {ex.startedAt && ex.finishedAt && <Info label="Duração" value={`${Math.round((+new Date(ex.finishedAt) - +new Date(ex.startedAt)) / 60000)} min`} />}
                {ex.result && <Info label="Resultado" value={RESULT_LABEL[ex.result]} />}
                {ex.finishedAt && <Info label="Necessita retorno" value={ex.needsReturn ? `Sim${ex.returnNotes ? ` — ${ex.returnNotes}` : ''}` : 'Não'} />}
                {ex.notDoneReason && <Info label="Motivo de não realização" value={ex.notDoneReason} />}
              </dl>
              {ex.report && <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800/60"><p className="mb-1 text-xs font-semibold uppercase text-slate-500">Relatório</p><p className="whitespace-pre-wrap">{ex.report}</p></div>}
              {ex.observations && <div className="mt-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800/60"><p className="mb-1 text-xs font-semibold uppercase text-slate-500">Observações</p><p className="whitespace-pre-wrap">{ex.observations}</p></div>}
              {isStaff && ex.needsReturn && <Link href={`/visitas/nova?clientId=${a.client.id}`} className="btn-secondary mt-4"><Repeat className="h-4 w-4" />Agendar retorno</Link>}
            </section>
          )}

          <Attachments a={a} canUpload={canAct} canDeleteAll={isStaff} meId={me.user.id} isAdmin={isAdmin} reload={load} />
        </div>

        <section className="card p-5">
          <h2 className="mb-4 flex items-center gap-2 font-semibold"><History className="h-4 w-4" />Histórico</h2>
          <ol className="relative space-y-5 border-l-2 border-slate-100 pl-5 dark:border-slate-800">
            {[...a.history].reverse().map((h) => (
              <li key={h.id} className="relative">
                <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-500 dark:border-slate-900" />
                <p className="text-sm font-semibold">{h.action}</p>
                {h.toStatus && h.fromStatus !== h.toStatus && <p className="text-xs text-slate-500">{h.fromStatus ? `${STATUS_LABEL[h.fromStatus]} → ` : ''}{STATUS_LABEL[h.toStatus]}</p>}
                <HistDetails d={h.details} />
                <p className="mt-0.5 text-xs text-slate-400">{h.userName} · {fDateTime(h.createdAt)}</p>
              </li>
            ))}
          </ol>
          <p className="mt-5 border-t border-slate-100 pt-3 text-xs text-slate-400 dark:border-slate-800">Criado por {a.createdBy?.name ?? '—'} em {fDateTime(a.createdAt)}. O histórico é permanente.</p>
        </section>
      </div>

      {/* --- Modais de ação --- */}
      <FinishModal open={modal === 'finish'} onClose={() => setModal(null)} onSubmit={async (d, files) => {
        const geo = await getPosition(6000);
        await act('finish', { ...d, geo }, 'Visita finalizada!', files);
      }} />
      <ReasonModal open={modal === 'not_done'} onClose={() => setModal(null)} title="Visita não realizada" label="Motivo" placeholder="Ex.: cliente ausente, endereço não localizado..." busy={busy === 'not_done'} onSubmit={(reason) => act('not_done', { reason }, 'Registrado como não realizada.')} />
      <ReasonModal open={modal === 'cancel'} onClose={() => setModal(null)} title="Cancelar visita" label="Motivo do cancelamento" danger busy={busy === 'cancel'} onSubmit={(reason) => act('cancel', { reason }, 'Visita cancelada.')} />
      <ReasonModal open={modal === 'note'} onClose={() => setModal(null)} title="Registrar ocorrência" label="Descreva a ocorrência" busy={busy === 'note'} onSubmit={(text) => act('note', { text }, 'Ocorrência registrada.')} />
      <ReasonModal open={modal === 'request_reschedule'} onClose={() => setModal(null)} title="Solicitar reagendamento" label="Motivo" extraLabel="Sugestão de nova data/horário (opcional)" busy={busy === 'request_reschedule'}
        onSubmit={(reason, suggestion) => act('request_reschedule', { reason, suggestion }, 'Solicitação enviada ao gestor.')} />
      <DateModal open={modal === 'reschedule'} onClose={() => setModal(null)} title="Reagendar visita" a={a} withReason busy={busy === 'reschedule'} onSubmit={(d) => act('reschedule', d, 'Visita reagendada.')} />
      <DateModal open={modal === 'duplicate'} onClose={() => setModal(null)} title="Duplicar agendamento" a={a} busy={busy === 'duplicate'} onSubmit={(d) => act('duplicate', d, 'Agendamento duplicado.')} />
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><dt className="text-xs text-slate-500">{label}</dt><dd className="font-medium">{value}</dd></div>;
}

function HistDetails({ d }: { d: Record<string, unknown> | null }) {
  if (!d) return null;
  const fmtV = (v: unknown): string => {
    if (v == null || v === '') return '—';
    if (typeof v === 'boolean') return v ? 'sim' : 'não';
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fDateTime(v);
    if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${fmtV(x)}`).join(', ');
    return String(v);
  };
  const LABEL: Record<string, string> = { inicio: 'Início', fim: 'Fim', responsavel: 'Responsável', novoResponsavel: 'Novo responsável', motivo: 'Motivo', sugestao: 'Sugestão', texto: 'Ocorrência', resultado: 'Resultado', retorno: 'Necessita retorno', observacoes: 'Observações', arquivos: 'Arquivos', arquivo: 'Arquivo', origem: 'Origem', novo: 'Nova visita', gps: 'GPS' };
  const entries = Object.entries(d).filter(([k]) => !['latitude', 'longitude', 'precisao', 'relatorio'].includes(k)).map(([k, v]) => [LABEL[k] ?? k, k === 'resultado' ? RESULT_LABEL[String(v)] ?? v : v] as const);
  if (!entries.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
      {entries.map(([k, v]) => (
        <li key={k}><span className="font-medium">{k}</span>: {v && typeof v === 'object' && 'de' in (v as object) && 'para' in (v as object)
          ? <>{fmtV((v as { de: unknown }).de)} → {fmtV((v as { para: unknown }).para)}</>
          : fmtV(v)}</li>
      ))}
    </ul>
  );
}

function Attachments({ a, canUpload, canDeleteAll, meId, isAdmin, reload }: { a: Appt; canUpload: boolean; canDeleteAll: boolean; meId: string; isAdmin: boolean; reload: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Att | null>(null);
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try { await uploadFiles(a.id, files); toast('success', 'Arquivos enviados.'); reload(); }
    catch (e) { toast('error', (e as Error).message); }
    finally { setBusy(false); }
  };
  const del = async (att: Att) => {
    try { await api(`/api/attachments/${att.id}`, { method: 'DELETE' }); toast('success', 'Anexo removido.'); reload(); }
    catch (e) { toast('error', (e as ClientError).message); }
  };
  const images = a.attachments.filter((x) => x.mimeType.startsWith('image/'));
  const docs = a.attachments.filter((x) => !x.mimeType.startsWith('image/'));
  const canDelete = (x: Att) => (a.status !== 'COMPLETED' || isAdmin) && (canDeleteAll || x.uploadedById === meId);
  return (
    <section className="card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Paperclip className="h-4 w-4" />Fotos e anexos ({a.attachments.length})</h2>
        {canUpload && (
          <div className="flex gap-2 no-print">
            <label className="btn-secondary cursor-pointer"><Camera className="h-4 w-4" />Tirar foto
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} /></label>
            <label className="btn-secondary cursor-pointer">{busy ? <Spinner className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}Anexar
              <input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} /></label>
          </div>
        )}
      </div>
      {!a.attachments.length && <p className="text-sm text-slate-500">Nenhum anexo.</p>}
      {images.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {images.map((x) => (
            <button key={x.id} onClick={() => setPreview(x)} className="group relative aspect-square overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
              <img src={`/api/attachments/${x.id}`} alt={x.fileName} className="h-full w-full object-cover transition group-hover:scale-105" loading="lazy" />
              {x.stage === 'EXECUTION' && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] text-white">execução</span>}
            </button>
          ))}
        </div>
      )}
      {docs.length > 0 && (
        <ul className="mt-3 space-y-1">
          {docs.map((x) => (
            <li key={x.id} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
              <FileText className="h-4 w-4 text-slate-400" />
              <a href={`/api/attachments/${x.id}`} target="_blank" rel="noreferrer" className="flex-1 truncate hover:text-brand-600">{x.fileName}</a>
              <span className="text-xs text-slate-400">{Math.round(x.size / 1024)} KB</span>
              <a href={`/api/attachments/${x.id}?download=1`} aria-label="Baixar"><Download className="h-4 w-4 text-slate-400 hover:text-brand-600" /></a>
              {canDelete(x) && <ConfirmButton className="text-slate-400 hover:text-red-600" danger title="Remover anexo" message={`Remover "${x.fileName}"?`} confirmText="Remover" onConfirm={() => del(x)}><Trash2 className="h-4 w-4" /></ConfirmButton>}
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.fileName ?? ''} size="xl"
        footer={preview && <>
          {canDelete(preview) && <ConfirmButton className="btn-secondary text-red-600" danger title="Remover foto" message="Remover esta foto?" confirmText="Remover" onConfirm={async () => { await del(preview); setPreview(null); }}><Trash2 className="h-4 w-4" />Remover</ConfirmButton>}
          <a className="btn-primary" href={`/api/attachments/${preview.id}?download=1`}><Download className="h-4 w-4" />Baixar</a>
        </>}>
        {preview && <><img src={`/api/attachments/${preview.id}`} alt={preview.fileName} className="mx-auto max-h-[70vh] rounded-xl" /><p className="mt-2 text-center text-xs text-slate-500">Enviado por {preview.uploadedBy?.name ?? '—'} em {fDateTime(preview.createdAt)}</p></>}
      </Modal>
    </section>
  );
}

function ReasonModal({ open, onClose, title, label, placeholder, onSubmit, busy, danger, extraLabel }: { open: boolean; onClose: () => void; title: string; label: string; placeholder?: string; onSubmit: (v: string, extra?: string) => Promise<boolean | void>; busy: boolean; danger?: boolean; extraLabel?: string }) {
  const [v, setV] = useState('');
  const [x, setX] = useState('');
  useEffect(() => { if (open) { setV(''); setX(''); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<>
      <button className="btn-secondary" onClick={onClose}>Voltar</button>
      <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy || v.trim().length < 3} onClick={() => onSubmit(v, x || undefined)}>{busy && <Spinner className="h-4 w-4" />}Confirmar</button>
    </>}>
      <Field label={label}><textarea className="input min-h-28" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} autoFocus /></Field>
      {extraLabel && <Field label={extraLabel} className="mt-3"><input className="input" value={x} onChange={(e) => setX(e.target.value)} placeholder="Ex.: quinta-feira à tarde" /></Field>}
    </Modal>
  );
}

function DateModal({ open, onClose, title, a, onSubmit, busy, withReason }: { open: boolean; onClose: () => void; title: string; a: Appt; onSubmit: (d: Record<string, unknown>) => Promise<boolean | void>; busy: boolean; withReason?: boolean }) {
  const dur = (+new Date(a.endAt) - +new Date(a.startAt)) / 60000;
  const [f, setF] = useState({ date: '', start: '', end: '', employeeId: a.employee.id, reason: '' });
  const [emps, setEmps] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    const s = new Date(a.startAt);
    const base = new Date(Math.max(Date.now(), +s));
    base.setDate(base.getDate() + (withReason ? 1 : 7));
    base.setHours(s.getHours(), s.getMinutes(), 0, 0);
    setF({ date: toDateInput(base), start: toTimeInput(base), end: toTimeInput(addMinutes(base, dur)), employeeId: a.employee.id, reason: '' });
    api('/api/employees').then(setEmps);
  }, [open, a, dur, withReason]);
  const invalid = !f.date || !f.start || !f.end || combine(f.date, f.end) <= combine(f.date, f.start);
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<>
      <button className="btn-secondary" onClick={onClose}>Voltar</button>
      <button className="btn-primary" disabled={busy || invalid} onClick={() => onSubmit({ startAt: combine(f.date, f.start).toISOString(), endAt: combine(f.date, f.end).toISOString(), employeeId: f.employeeId, ...(withReason ? { reason: f.reason } : {}) })}>{busy && <Spinner className="h-4 w-4" />}Confirmar</button>
    </>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">Atual: {fDate(a.startAt)} {fTime(a.startAt)}–{fTime(a.endAt)} · {a.employee.name}</p>
        <Field label="Nova data"><input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Início"><input type="time" className="input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value, end: e.target.value ? toTimeInput(addMinutes(combine(f.date, e.target.value), dur)) : f.end })} /></Field>
          <Field label="Término"><input type="time" className="input" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        </div>
        <Field label="Responsável"><select className="input" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
        {withReason && <Field label="Motivo (opcional)"><input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>}
        <p className="text-xs text-slate-500">O sistema verifica conflitos de horário do funcionário antes de salvar.</p>
      </div>
    </Modal>
  );
}

function FinishModal({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (d: Record<string, unknown>, files: File[]) => Promise<void> }) {
  const [f, setF] = useState({ report: '', observations: '', result: 'SUCCESS', needsReturn: false, returnNotes: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF({ report: '', observations: '', result: 'SUCCESS', needsReturn: false, returnNotes: '' }); setFiles([]); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Finalizar visita" size="lg" footer={<>
      <button className="btn-secondary" onClick={onClose}>Voltar</button>
      <button className="btn-success btn-lg sm:py-2.5 sm:text-sm" disabled={busy || f.report.trim().length < 3} onClick={async () => { setBusy(true); try { await onSubmit(f, files); } finally { setBusy(false); } }}>{busy ? <Spinner className="h-4 w-4" /> : <CheckCircle2 className="h-5 w-5" />}Concluir visita</button>
    </>}>
      <div className="space-y-4">
        <Field label="Resultado da visita" required>
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(RESULT_LABEL).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setF({ ...f, result: k })} className={`rounded-xl border px-2 py-3 text-xs font-semibold transition ${f.result === k ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300' : 'border-slate-200 dark:border-slate-700'}`}>{l}</button>
            ))}
          </div>
        </Field>
        <Field label="Relatório da visita" required><textarea className="input min-h-32" value={f.report} onChange={(e) => setF({ ...f, report: e.target.value })} placeholder="O que foi feito, peças utilizadas, orientações ao cliente..." /></Field>
        <Field label="Observações"><textarea className="input min-h-20" value={f.observations} onChange={(e) => setF({ ...f, observations: e.target.value })} /></Field>
        <label className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm font-medium dark:border-slate-700">
          <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={f.needsReturn} onChange={(e) => setF({ ...f, needsReturn: e.target.checked })} />Necessita retorno
        </label>
        {f.needsReturn && <Field label="Detalhes do retorno"><input className="input" value={f.returnNotes} onChange={(e) => setF({ ...f, returnNotes: e.target.value })} /></Field>}
        <div>
          <p className="label">Fotos e documentos</p>
          <div className="flex gap-2">
            <label className="btn-secondary flex-1 cursor-pointer"><Camera className="h-4 w-4" />Tirar foto<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { setFiles((s) => [...s, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} /></label>
            <label className="btn-secondary flex-1 cursor-pointer"><Paperclip className="h-4 w-4" />Arquivos<input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => { setFiles((s) => [...s, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} /></label>
          </div>
          {files.length > 0 && <ul className="mt-2 space-y-1 text-xs">{files.map((x, i) => <li key={i} className="flex justify-between rounded-lg bg-slate-50 px-2 py-1 dark:bg-slate-800"><span className="truncate">{x.name}</span><button onClick={() => setFiles((s) => s.filter((_, j) => j !== i))} className="text-red-600">remover</button></li>)}</ul>}
        </div>
        <p className="text-xs text-slate-500">O horário de conclusão é registrado automaticamente.</p>
      </div>
    </Modal>
  );
}
