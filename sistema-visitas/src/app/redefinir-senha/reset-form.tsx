'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { Field, Loading, Spinner } from '@/components/ui';
import { AuthLayout } from '@/components/auth-layout';

export function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<'checking' | 'invalid' | 'form' | 'done'>('checking');
  const [who, setWho] = useState('');
  const [f, setF] = useState({ password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ email: string }>(`/api/auth/reset?token=${encodeURIComponent(token)}`)
      .then((r) => { setWho(r.email); setState('form'); })
      .catch((e) => { setErr((e as ClientError).message); setState('invalid'); });
  }, [token]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.password !== f.confirm) return setErr('As senhas não conferem.');
    setBusy(true); setErr('');
    try { await api('/api/auth/reset', { body: { token, password: f.password } }); setState('done'); }
    catch (e) { setErr((e as ClientError).message); }
    finally { setBusy(false); }
  };
  return (
    <AuthLayout title="Criar nova senha" subtitle={who ? `Conta: ${who}` : 'Defina uma nova senha de acesso.'}>
      {state === 'checking' && <Loading text="Verificando link..." />}
      {state === 'invalid' && <div className="space-y-4"><p className="flex gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{err}</p><Link href="/esqueci-senha" className="btn-primary w-full">Solicitar novo link</Link></div>}
      {state === 'done' && <div className="space-y-4"><p className="flex gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />Senha alterada! Entre com a nova senha.</p><Link href="/login" className="btn-primary btn-lg w-full">Ir para o login</Link></div>}
      {state === 'form' && (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Nova senha" hint="Mínimo de 8 caracteres, com letras e números."><input type="password" className="input" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required autoFocus /></Field>
          <Field label="Confirmar nova senha"><input type="password" className="input" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required /></Field>
          {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{err}</p>}
          <button className="btn-primary btn-lg w-full" disabled={busy}>{busy && <Spinner />}Salvar nova senha</button>
        </form>
      )}
    </AuthLayout>
  );
}
