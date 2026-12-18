'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ClientError } from '@/lib/client';
import { Field, Spinner } from '@/components/ui';
import { AuthLayout } from '@/components/auth-layout';

export default function Cadastro() {
  const router = useRouter();
  const [f, setF] = useState({ companyName: '', name: '', email: '', password: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr({}); setMsg('');
    try { await api('/api/auth/register', { body: { ...f, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }); router.replace('/configuracoes'); }
    catch (e) { if (e instanceof ClientError) { setErr(e.fields ?? {}); setMsg(e.message); } setBusy(false); }
  };
  return (
    <AuthLayout title="Cadastrar empresa" subtitle="Crie o acesso de administrador da sua empresa.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome da empresa" error={err.companyName}><input className="input" value={f.companyName} onChange={set('companyName')} required /></Field>
        <Field label="Seu nome" error={err.name}><input className="input" value={f.name} onChange={set('name')} required /></Field>
        <Field label="E-mail" error={err.email}><input type="email" className="input" autoComplete="username" value={f.email} onChange={set('email')} required /></Field>
        <Field label="Senha" error={err.password} hint="Mínimo de 8 caracteres, com letras e números."><input type="password" className="input" autoComplete="new-password" value={f.password} onChange={set('password')} required /></Field>
        {msg && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300">{msg}</p>}
        <button className="btn-primary btn-lg w-full" disabled={busy}>{busy && <Spinner />}Criar conta</button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">Já tem acesso? <Link href="/login" className="font-semibold text-brand-600 hover:underline">Entrar</Link></p>
    </AuthLayout>
  );
}
