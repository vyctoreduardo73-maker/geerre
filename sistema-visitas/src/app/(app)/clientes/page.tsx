'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Search, Users, Phone, MapPin, ChevronRight } from 'lucide-react';
import { api, qs } from '@/lib/client';
import { EmptyState, Loading, PageHeader } from '@/components/ui';
import { formatDocument, formatPhone } from '@/lib/validators';

type Row = { id: string; name: string; document: string | null; phone: string | null; whatsapp: string | null; city: string | null; state: string | null; contactName: string | null; _count: { appointments: number } };

export default function Clientes() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Row[]; total: number; pages: number } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => api(`/api/clients${qs({ q, page })}`).then(setData), 250);
    return () => clearTimeout(t);
  }, [q, page]);

  return (
    <div>
      <PageHeader title="Clientes" subtitle={data ? `${data.total} cliente(s) cadastrado(s)` : undefined} actions={<Link href="/clientes/novo" className="btn-primary"><Plus className="h-4 w-4" />Novo cliente</Link>} />
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Pesquisar por nome, CPF/CNPJ, telefone ou cidade" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Pesquisar clientes" />
      </div>
      {!data ? <Loading /> : !data.items.length ? (
        <div className="card"><EmptyState icon={Users} title={q ? 'Nenhum cliente encontrado' : 'Nenhum cliente cadastrado'} action={<Link href="/clientes/novo" className="btn-primary">Cadastrar cliente</Link>} /></div>
      ) : (
        <>
          {/* Tabela no computador */}
          <div className="card hidden overflow-hidden md:block">
            <table className="table-base">
              <thead><tr><th>Cliente</th><th>Documento</th><th>Telefone</th><th>Cidade</th><th className="text-right">Visitas</th><th /></tr></thead>
              <tbody>
                {data.items.map((c) => (
                  <tr key={c.id} className="cursor-pointer" onClick={() => (window.location.href = `/clientes/${c.id}`)}>
                    <td><Link href={`/clientes/${c.id}`} className="font-medium hover:text-brand-600">{c.name}</Link>{c.contactName && <p className="text-xs text-slate-500">{c.contactName}</p>}</td>
                    <td className="tabular-nums text-slate-600 dark:text-slate-300">{formatDocument(c.document) || '—'}</td>
                    <td className="tabular-nums">{formatPhone(c.phone || c.whatsapp) || '—'}</td>
                    <td>{c.city ? `${c.city}/${c.state ?? ''}` : '—'}</td>
                    <td className="text-right tabular-nums">{c._count.appointments}</td>
                    <td className="w-8"><ChevronRight className="h-4 w-4 text-slate-400" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Cartões no celular */}
          <ul className="space-y-2 md:hidden">
            {data.items.map((c) => (
              <li key={c.id}><Link href={`/clientes/${c.id}`} className="card block p-4">
                <p className="font-semibold">{c.name}</p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
                  {(c.phone || c.whatsapp) && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{formatPhone(c.phone || c.whatsapp)}</span>}
                  {c.city && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{c.city}/{c.state}</span>}
                  <span>{c._count.appointments} visita(s)</span>
                </div>
              </Link></li>
            ))}
          </ul>
          {data.pages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-2">
              <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
              <span className="text-sm text-slate-500">Página {page} de {data.pages}</span>
              <button className="btn-secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Próxima</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
