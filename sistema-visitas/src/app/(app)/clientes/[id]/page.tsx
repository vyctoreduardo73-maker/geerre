'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil, Trash2, Phone, Mail, MapPin, Navigation, MessageCircle, CalendarPlus, ClipboardList, FileText, User } from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { ConfirmButton, EmptyState, Loading, PageHeader, StatusBadge, useToast } from '@/components/ui';
import { useApp } from '@/components/app-context';
import { clientAddress, formatDocument, formatPhone, mapsEmbed, mapsLink, whatsappLink } from '@/lib/validators';
import { fDateTime } from '@/lib/dates';
import { RESULT_LABEL } from '@/lib/constants';

type Client = Record<string, any>;
type Appt = { id: string; code: number; startAt: string; status: string; type: string; subject: string; employee: { name: string }; execution: { result: string | null; needsReturn: boolean } | null };

export default function ClientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { isStaff } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<{ client: Client; appointments: Appt[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/api/clients/${id}`).then(setData).catch((e) => setError(e.message)); }, [id]);
  if (error) return <div className="card"><EmptyState title={error} /></div>;
  if (!data) return <Loading />;
  const c = data.client;
  const address = clientAddress(c);
  const embed = mapsEmbed(address, c.latitude, c.longitude);
  const wa = whatsappLink(c.whatsapp || c.phone);
  const done = data.appointments.filter((a) => a.status === 'COMPLETED').length;

  const remove = async () => {
    try { await api(`/api/clients/${id}`, { method: 'DELETE' }); toast('success', 'Cliente excluído.'); router.replace('/clientes'); }
    catch (e) { toast('error', (e as ClientError).message); }
  };

  return (
    <div>
      <PageHeader title={c.name} subtitle={[formatDocument(c.document), c.contactName && `Responsável: ${c.contactName}`].filter(Boolean).join(' · ')}
        actions={isStaff && <>
          <Link href={`/visitas/nova?clientId=${id}`} className="btn-primary"><CalendarPlus className="h-4 w-4" />Agendar visita</Link>
          <Link href={`/clientes/${id}/editar`} className="btn-secondary"><Pencil className="h-4 w-4" />Editar</Link>
          <ConfirmButton className="btn-secondary text-red-600" danger title="Excluir cliente" message="Tem certeza? Clientes com visitas no histórico não podem ser excluídos." confirmText="Excluir" onConfirm={remove}><Trash2 className="h-4 w-4" /></ConfirmButton>
        </>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <section className="card space-y-3 p-5 text-sm">
            <h2 className="font-semibold">Contato</h2>
            {c.contactName && <p className="flex items-center gap-2"><User className="h-4 w-4 text-slate-400" />{c.contactName}</p>}
            {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-2 hover:text-brand-600"><Phone className="h-4 w-4 text-slate-400" />{formatPhone(c.phone)}</a>}
            {c.whatsapp && <p className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-slate-400" />{formatPhone(c.whatsapp)}</p>}
            {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-2 break-all hover:text-brand-600"><Mail className="h-4 w-4 shrink-0 text-slate-400" />{c.email}</a>}
            <div className="flex flex-wrap gap-2 pt-2">
              {c.phone && <a href={`tel:${c.phone}`} className="btn-secondary btn-sm"><Phone className="h-3.5 w-3.5" />Ligar</a>}
              {wa && <a href={wa} target="_blank" rel="noreferrer" className="btn-sm btn bg-[#25d366] text-white hover:bg-[#1fb457]"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>}
            </div>
          </section>
          <section className="card space-y-3 p-5 text-sm">
            <h2 className="font-semibold">Endereço</h2>
            {address ? <p className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{address}</p> : <p className="text-slate-500">Endereço não informado.</p>}
            {c.reference && <p className="text-slate-500">Referência: {c.reference}</p>}
            {embed && <iframe title="Mapa" src={embed} className="h-56 w-full rounded-xl border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />}
            {address && <a href={mapsLink(address, c.latitude, c.longitude)!} target="_blank" rel="noreferrer" className="btn-secondary w-full"><Navigation className="h-4 w-4" />Abrir no Google Maps</a>}
          </section>
          {c.notes && <section className="card p-5 text-sm"><h2 className="mb-2 font-semibold">Observações</h2><p className="whitespace-pre-wrap text-slate-600 dark:text-slate-300">{c.notes}</p></section>}
        </div>

        <section className="card lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 p-5 dark:border-slate-800">
            <h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="h-4 w-4" />Histórico de visitas</h2>
            <span className="text-sm text-slate-500">{data.appointments.length} visita(s) · {done} concluída(s)</span>
          </div>
          {data.appointments.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.appointments.map((a) => (
                <li key={a.id}>
                  <Link href={`/visitas/${a.id}`} className="flex flex-col gap-1 px-5 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:flex-row sm:items-center sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">#{a.code} · {a.subject}</p>
                      <p className="text-xs text-slate-500">{fDateTime(a.startAt)} · {a.type} · {a.employee.name}</p>
                      {a.execution?.result && <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><FileText className="h-3 w-3" />{RESULT_LABEL[a.execution.result]}{a.execution.needsReturn && ' · necessita retorno'}</p>}
                    </div>
                    <StatusBadge status={a.status} startAt={a.startAt} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={ClipboardList} title="Nenhuma visita para este cliente" />}
        </section>
      </div>
    </div>
  );
}
