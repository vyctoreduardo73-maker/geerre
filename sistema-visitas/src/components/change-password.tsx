'use client';
import { useState } from 'react';
import { Field, Modal, Spinner, useToast } from './ui';
import { api, ClientError } from '@/lib/client';

export function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState({ current: '', password: '', confirm: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.password !== f.confirm) return setErr({ confirm: 'As senhas não conferem.' });
    setBusy(true); setErr({});
    try {
      await api('/api/auth/password', { body: { current: f.current, password: f.password } });
      toast('success', 'Senha alterada com sucesso.');
      setF({ current: '', password: '', confirm: '' });
      onClose();
    } catch (e) {
      if (e instanceof ClientError) { setErr(e.fields ?? {}); toast('error', e.message); }
    } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Alterar senha" size="sm">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Senha atual" error={err.current}><input type="password" className="input" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required /></Field>
        <Field label="Nova senha" error={err.password} hint="Mínimo de 8 caracteres, com letras e números."><input type="password" className="input" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></Field>
        <Field label="Confirmar nova senha" error={err.confirm}><input type="password" className="input" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={busy}>{busy && <Spinner className="h-4 w-4" />}Salvar</button>
        </div>
      </form>
    </Modal>
  );
}
