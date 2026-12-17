'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AppointmentForm, type AppointmentInitial } from '@/components/appointment-form';
import { Loading, PageHeader } from '@/components/ui';
import { api } from '@/lib/client';
import { useApp } from '@/components/app-context';
import { addMinutes } from 'date-fns';

function Inner() {
  const sp = useSearchParams();
  const { me } = useApp();
  const [init, setInit] = useState<AppointmentInitial | null>(null);
  useEffect(() => {
    if (!me) return;
    (async () => {
      const i: AppointmentInitial = {};
      const clientId = sp.get('clientId');
      if (clientId) { const r = await api(`/api/clients/${clientId}`).catch(() => null); if (r) i.client = r.client; }
      const date = sp.get('date'), time = sp.get('time') ?? me.company.openTime;
      if (date) { const s = new Date(`${date}T${time}:00`); i.startAt = s.toISOString(); i.endAt = addMinutes(s, me.company.defaultDuration).toISOString(); }
      if (sp.get('employeeId')) i.employeeId = sp.get('employeeId')!;
      setInit(i);
    })();
  }, [sp, me]);
  return init ? <AppointmentForm initial={init} /> : <Loading />;
}

export default function Page() {
  return <div><PageHeader title="Agendar visita" subtitle="Preencha os dados. O sistema impede conflitos de horário para o mesmo funcionário." /><Suspense><Inner /></Suspense></div>;
}
