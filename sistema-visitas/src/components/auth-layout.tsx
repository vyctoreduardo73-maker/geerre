import { CheckCircle2 } from 'lucide-react';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        {/* Arco vermelho e azul-claro inspirados no logotipo */}
        <div className="absolute -right-40 -top-40 h-[28rem] w-[28rem] rounded-full border-[28px] border-accent-600/80 border-t-transparent border-r-transparent rotate-12" />
        <div className="absolute -bottom-48 -left-24 h-[30rem] w-[30rem] rounded-full border-[22px] border-sky2-300/30 border-b-transparent border-l-transparent" />
        <div className="relative flex items-center gap-3">
          <img src="/logo.png" alt="CMM Sistemas" className="h-14 w-14 rounded-full shadow-lg ring-4 ring-white/10" />
          <div className="leading-tight">
            <p className="text-lg font-extrabold tracking-wide">CMM SISTEMAS</p>
            <p className="text-sm text-brand-200">Agenda de Visitas</p>
          </div>
        </div>
        <div className="relative">
          <h2 className="max-w-md text-4xl font-bold leading-tight">Organize, acompanhe e comprove cada visita da sua equipe.</h2>
          <ul className="mt-8 space-y-3 text-brand-100">
            {['Calendário com status por cores', 'Check-in com GPS pelo celular', 'Relatórios em PDF e Excel', 'Histórico e auditoria completos'].map((t) => (
              <li key={t} className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-accent-400" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-brand-200">Acesse pelo computador, tablet ou celular.</p>
      </div>
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/logo.png" alt="CMM Sistemas" className="h-12 w-12 rounded-full shadow" />
            <div className="leading-tight"><p className="text-lg font-extrabold text-brand-900 dark:text-white">CMM SISTEMAS</p><p className="text-xs text-slate-500">Agenda de Visitas</p></div>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{title}</h1>
          <p className="mb-8 mt-1 text-sm text-slate-500">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
