'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarCheck2, Lock, Mail } from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { Spinner } from '@/components/ui';
import { AuthLayout } from '@/components/auth-layout';

export function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [signup, setSignup] = useState(false);
  useEffect(() => { api<{ enabled: boolean }>('/api/auth/register').then((r) => setSignup(r.enabled)).catch(() => {}); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api<{ role: string }>('/api/auth/login', { body: { email, password } });
      const next = sp.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : r.role === 'EMPLOYEE' ? '/minha-agenda' : '/dashboard');
      router.refresh();
    } catch (e) {
      setError(e instanceof ClientError ? e.message : 'Não foi possível entrar.');
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Acesse sua conta" subtitle="Entre para gerenciar a agenda de visitas.">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">E-mail</label>
          <div className="relative"><Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input id="email" type="email" className="input pl-9" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></div>
        </div>
        <div>
          <div className="flex items-center justify-between"><label className="label" htmlFor="password">Senha</label><Link href="/esqueci-senha" className="mb-1 text-xs font-semibold text-brand-600 hover:underline">Esqueci minha senha</Link></div>
          <div className="relative"><Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input id="password" type="password" className="input pl-9" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</p>}
        <button className="btn-primary btn-lg w-full" disabled={busy}>{busy ? <Spinner className="h-5 w-5" /> : <CalendarCheck2 className="h-5 w-5" />}Entrar</button>
      </form>
      {signup && <p className="mt-6 text-center text-sm text-slate-500">Sua empresa ainda não usa o sistema? <Link href="/cadastro" className="font-semibold text-brand-600 hover:underline">Cadastre-se</Link></p>}
    </AuthLayout>
  );
}
