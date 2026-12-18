'use client';
import { use, useEffect, useState } from 'react';
import { ClientForm, type ClientData } from '@/components/client-form';
import { Loading, PageHeader } from '@/components/ui';
import { api } from '@/lib/client';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [c, setC] = useState<ClientData | null>(null);
  useEffect(() => { api<{ client: ClientData }>(`/api/clients/${id}`).then((r) => setC(r.client)); }, [id]);
  return <div className="mx-auto max-w-4xl"><PageHeader title="Editar cliente" />{c ? <ClientForm initial={c} /> : <Loading />}</div>;
}
