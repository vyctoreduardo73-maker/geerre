import { CalendarDays, CheckCircle2 } from 'lucide-react';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-brand-700 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-500/40 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-indigo-400/30 blur-3xl" />
        <div className="relative flex items-center gap-3 text-lg font-bold"><div className="grid h-10 w-10 place-items-center rounded-xl bg-white/15"><CalendarDays className="h-5 w-5" /></div>Agenda de Visitas</div>
        <div className="relative">
          <h2 className="max-w-md text-4xl font-bold leading-tight">Organize, acompanhe e comprove cada visita da sua equipe.</h2>
          <ul className="mt-8 space-y-3 text-brand-100">
            {['Calendário com status por cores', 'Check-in com GPS pelo celular', 'Relatórios em PDF e Excel', 'Histórico e auditoria completos'].map((t) => (
              <li key={t} className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-emerald-300" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-brand-200">Acesse pelo computador, tablet ou celular.</p>
      </div>
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden"><div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-white"><CalendarDays className="h-5 w-5" /></div><span className="text-lg font-bold">Agenda de Visitas</span></div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{title}</h1>
          <p className="mb-8 mt-1 text-sm text-slate-500">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
