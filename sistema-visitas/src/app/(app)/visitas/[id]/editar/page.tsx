'use client';
import { use, useEffect, useState } from 'react';
import { AppointmentForm, type AppointmentInitial } from '@/components/appointment-form';
import { Loading, PageHeader } from '@/components/ui';
import { api } from '@/lib/client';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [a, setA] = useState<(AppointmentInitial & { code: number; employee: { id: string } }) | null>(null);
  useEffect(() => { api(`/api/appointments/${id}`).then(setA); }, [id]);
  return (
    <div>
      <PageHeader title={a ? `Editar visita #${a.code}` : 'Editar visita'} />
      {a ? <AppointmentForm initial={{ ...a, employeeId: a.employee.id }} /> : <Loading />}
    </div>
  );
}
