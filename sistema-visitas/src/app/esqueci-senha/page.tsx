'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Mail, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { Spinner } from '@/components/ui';
import { AuthLayout } from '@/components/auth-layout';

export default function EsqueciSenha() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | { emailEnabled: boolean }>(null);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { setSent(await api('/api/auth/forgot', { body: { email } })); }
    catch (e) { setError(e instanceof ClientError ? e.message : 'Não foi possível enviar.'); }
    finally { setBusy(false); }
  };
  return (
    <AuthLayout title="Esqueci minha senha" subtitle="Informe seu e-mail de acesso para receber um link de redefinição.">
      {sent ? (
        <div className="space-y-4 text-sm">
          <p className="flex gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha. Ele vale por 1 hora.</p>
          {!sent.emailEnabled && <p className="rounded-xl bg-amber-50 p-3 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">O envio de e-mails ainda não está configurado neste sistema. Peça ao administrador da sua empresa para gerar um link de redefinição em <b>Usuários e permissões</b>.</p>}
          <Link href="/login" className="btn-secondary w-full"><ArrowLeft className="h-4 w-4" />Voltar para o login</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label" htmlFor="email">E-mail</label>
            <div className="relative"><Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input id="email" type="email" className="input pl-9" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></div>
          </div>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</p>}
          <button className="btn-primary btn-lg w-full" disabled={busy}>{busy && <Spinner />}Enviar link</button>
          <Link href="/login" className="block text-center text-sm font-semibold text-brand-600 hover:underline">Voltar para o login</Link>
        </form>
      )}
    </AuthLayout>
  );
}
