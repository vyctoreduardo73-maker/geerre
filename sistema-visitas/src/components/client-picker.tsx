'use client';
import { useEffect, useRef, useState } from 'react';
import { Search, Plus, Check } from 'lucide-react';
import { api, qs } from '@/lib/client';
import { formatDocument } from '@/lib/validators';
import { Modal } from './ui';
import { ClientForm } from './client-form';

export type PickedClient = { id: string; name: string; document?: string | null; street?: string | null; number?: string | null; complement?: string | null; district?: string | null; city?: string | null; state?: string | null; zipCode?: string | null };

export function ClientPicker({ value, onChange, error }: { value: PickedClient | null; onChange: (c: PickedClient) => void; error?: string }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PickedClient[]>([]);
  const [create, setCreate] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => api<{ items: PickedClient[] }>(`/api/clients${qs({ q, limit: 15 })}`).then((r) => setItems(r.items)), 200);
    return () => clearTimeout(t);
  }, [q, open]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div ref={box} className="relative">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className={`input pl-9 ${error ? 'input-error' : ''}`} placeholder={value ? value.name : 'Buscar cliente por nome, documento ou telefone'} value={open ? q : value?.name ?? ''}
            onFocus={() => { setOpen(true); setQ(''); }} onChange={(e) => setQ(e.target.value)} aria-label="Cliente" role="combobox" aria-expanded={open} />
        </div>
        <button type="button" className="btn-secondary px-3" onClick={() => setCreate(true)} title="Cadastrar novo cliente" aria-label="Novo cliente"><Plus className="h-4 w-4" /></button>
      </div>
      {open && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900" role="listbox">
          {items.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">Nenhum cliente encontrado. <button type="button" className="font-semibold text-brand-600" onClick={() => setCreate(true)}>Cadastrar novo</button></li>}
          {items.map((c) => (
            <li key={c.id}>
              <button type="button" role="option" aria-selected={value?.id === c.id} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => { onChange(c); setOpen(false); }}>
                <span className="flex-1"><span className="font-medium">{c.name}</span><span className="block text-xs text-slate-500">{[formatDocument(c.document), c.city].filter(Boolean).join(' · ')}</span></span>
                {value?.id === c.id && <Check className="h-4 w-4 text-brand-600" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={create} onClose={() => setCreate(false)} title="Novo cliente" size="xl">
        <ClientForm onCancel={() => setCreate(false)} onSaved={async (c) => { const full = await api<{ client: PickedClient }>(`/api/clients/${c.id}`); onChange(full.client); setCreate(false); setOpen(false); }} />
      </Modal>
    </div>
  );
}
