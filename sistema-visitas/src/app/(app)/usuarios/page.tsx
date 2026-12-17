'use client';
import { useEffect, useState } from 'react';
import { Plus, Pencil, UserX, ShieldCheck, Shield, User, KeyRound, Copy, MessageCircle } from 'lucide-react';
import { api, ClientError } from '@/lib/client';
import { fDateTime } from '@/lib/dates';
import { ROLE_LABEL } from '@/lib/constants';
import { formatPhone, whatsappLink } from '@/lib/validators';
import { useApp } from '@/components/app-context';
import { ConfirmButton, Field, Loading, Modal, PageHeader, Spinner, useToast } from '@/components/ui';

type U = { id: string; name: string; email: string; role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE'; active: boolean; lastLoginAt: string | null; employee: { id: string; phone: string | null; position: string | null; color: string; active: boolean } | null };
const PERMS: Record<string, string[]> = {
  ADMIN: ['Acesso completo', 'Gerenciar usuários e permissões', 'Gerenciar clientes e agendamentos', 'Relatórios e auditoria', 'Configurar o sistema'],
  MANAGER: ['Gerenciar visitas e agendamentos', 'Gerenciar clientes', 'Visualizar funcionários', 'Consultar relatórios'],
  EMPLOYEE: ['Visualizar somente suas visitas', 'Atualizar status e registrar execução', 'Anexar fotos e observações', 'Solicitar reagendamento'],
};
const EMPTY = { name: '', email: '', role: 'EMPLOYEE' as U['role'], password: '', active: true, isEmployee: true, phone: '', position: '', color: '#3467f6' };

export default function Usuarios() {
  const { me } = useApp();
  const toast = useToast();
  const [list, setList] = useState<U[] | null>(null);
  const [edit, setEdit] = useState<(typeof EMPTY & { id?: string }) | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [resetLink, setResetLink] = useState<{ user: U; link: string } | null>(null);
  const load = () => api<U[]>('/api/users').then(setList);
  const genLink = async (u: U) => {
    try { const r = await api<{ link: string }>(`/api/users/${u.id}/reset-link`, { method: 'POST' }); setResetLink({ user: u, link: r.link }); }
    catch (e) { toast('error', (e as ClientError).message); }
  };
  useEffect(() => { load(); }, []);

  const openEdit = (u?: U) => {
    setErr({});
    setEdit(u ? { id: u.id, name: u.name, email: u.email, role: u.role, password: '', active: u.active, isEmployee: !!u.employee?.active, phone: u.employee?.phone ? formatPhone(u.employee.phone) : '', position: u.employee?.position ?? '', color: u.employee?.color ?? '#3467f6' } : { ...EMPTY });
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    setBusy(true); setErr({});
    try {
      await api(edit.id ? `/api/users/${edit.id}` : '/api/users', { method: edit.id ? 'PUT' : 'POST', body: { ...edit, password: edit.password || null } });
      toast('success', edit.id ? 'Usuário atualizado.' : 'Usuário criado.');
      setEdit(null); load();
    } catch (e) { if (e instanceof ClientError) { setErr(e.fields ?? {}); toast('error', e.message); } }
    finally { setBusy(false); }
  };
  const deactivate = async (u: U) => {
    try { await api(`/api/users/${u.id}`, { method: 'DELETE' }); toast('success', 'Usuário desativado.'); load(); } catch (e) { toast('error', (e as ClientError).message); }
  };
  const RoleIcon = ({ r }: { r: string }) => r === 'ADMIN' ? <ShieldCheck className="h-4 w-4 text-brand-600" /> : r === 'MANAGER' ? <Shield className="h-4 w-4 text-violet-600" /> : <User className="h-4 w-4 text-slate-500" />;

  return (
    <div>
      <PageHeader title="Usuários e permissões" subtitle="Cadastre os acessos e defina o nível de cada pessoa." actions={<button className="btn-primary" onClick={() => openEdit()}><Plus className="h-4 w-4" />Novo usuário</button>} />
      <div className="mb-6 grid gap-3 md:grid-cols-3">
        {(['ADMIN', 'MANAGER', 'EMPLOYEE'] as const).map((r) => (
          <div key={r} className="card p-4">
            <p className="mb-2 flex items-center gap-2 font-semibold"><RoleIcon r={r} />{ROLE_LABEL[r]}</p>
            <ul className="space-y-1 text-xs text-slate-500">{PERMS[r].map((p) => <li key={p}>• {p}</li>)}</ul>
          </div>
        ))}
      </div>
      {!list ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Nome</th><th>E-mail</th><th>Nível</th><th>Funcionário</th><th>Último acesso</th><th>Situação</th><th /></tr></thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.id} className={u.active ? '' : 'opacity-60'}>
                  <td className="font-medium"><span className="flex items-center gap-2">{u.employee && <span className="h-2.5 w-2.5 rounded-full" style={{ background: u.employee.color }} />}{u.name}</span></td>
                  <td className="text-slate-600 dark:text-slate-300">{u.email}</td>
                  <td><span className="flex items-center gap-1.5"><RoleIcon r={u.role} />{ROLE_LABEL[u.role]}</span></td>
                  <td>{u.employee?.active ? (u.employee.position || 'Sim') : 'Não'}</td>
                  <td className="whitespace-nowrap text-xs text-slate-500">{u.lastLoginAt ? fDateTime(u.lastLoginAt) : 'Nunca'}</td>
                  <td>{u.active ? <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Ativo</span> : <span className="chip bg-slate-100 text-slate-500 dark:bg-slate-800">Inativo</span>}</td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn-ghost p-2" onClick={() => openEdit(u)} aria-label={`Editar ${u.name}`} title="Editar"><Pencil className="h-4 w-4" /></button>
                    {u.active && <button className="btn-ghost p-2" onClick={() => genLink(u)} aria-label={`Gerar link de redefinição de senha para ${u.name}`} title="Gerar link de redefinição de senha"><KeyRound className="h-4 w-4" /></button>}
                    {u.active && u.id !== me?.user.id && <ConfirmButton className="btn-ghost p-2 text-red-600" danger title="Desativar usuário" message={`Desativar ${u.name}? O acesso será bloqueado e o histórico mantido.`} confirmText="Desativar" onConfirm={() => deactivate(u)}><UserX className="h-4 w-4" /></ConfirmButton>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!resetLink} onClose={() => setResetLink(null)} title="Link de redefinição de senha" size="md"
        footer={resetLink && <>
          {whatsappLink(resetLink.user.employee?.phone) && <a className="btn bg-[#25d366] text-white hover:bg-[#1fb457]" target="_blank" rel="noreferrer" href={whatsappLink(resetLink.user.employee?.phone, `Olá, ${resetLink.user.name}! Use este link para criar sua nova senha no sistema de visitas (vale por 24 horas): ${resetLink.link}`)!}><MessageCircle className="h-4 w-4" />Enviar por WhatsApp</a>}
          <button className="btn-primary" onClick={async () => { await navigator.clipboard.writeText(resetLink.link); toast('success', 'Link copiado.'); }}><Copy className="h-4 w-4" />Copiar link</button>
        </>}>
        {resetLink && <div className="space-y-3 text-sm">
          <p>Envie este link para <b>{resetLink.user.name}</b>. Ele vale por <b>24 horas</b> e só pode ser usado uma vez. Links gerados antes deixam de valer.</p>
          <input readOnly className="input font-mono text-xs" value={resetLink.link} onFocus={(e) => e.target.select()} aria-label="Link de redefinição" />
        </div>}
      </Modal>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar usuário' : 'Novo usuário'} size="lg">
        {edit && (
          <form onSubmit={save} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nome" required error={err.name}><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
              <Field label="E-mail (login)" required error={err.email}><input type="email" className="input" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} required /></Field>
              <Field label="Nível de acesso" required>
                <select className="input" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as U['role'], isEmployee: e.target.value === 'EMPLOYEE' ? true : edit.isEmployee })}>
                  {(['ADMIN', 'MANAGER', 'EMPLOYEE'] as const).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
              </Field>
              <Field label={edit.id ? 'Nova senha (deixe em branco para manter)' : 'Senha'} required={!edit.id} error={err.password} hint="Mínimo 8 caracteres, com letras e números.">
                <input type="password" className="input" autoComplete="new-password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
              </Field>
            </div>
            <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-brand-600" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />Usuário ativo</label>
            <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
              <label className="flex items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-brand-600" disabled={edit.role === 'EMPLOYEE'} checked={edit.isEmployee || edit.role === 'EMPLOYEE'} onChange={(e) => setEdit({ ...edit, isEmployee: e.target.checked })} />Realiza visitas (perfil de funcionário)</label>
              {(edit.isEmployee || edit.role === 'EMPLOYEE') && (
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <Field label="Cargo / função" error={err.position}><input className="input" value={edit.position} onChange={(e) => setEdit({ ...edit, position: e.target.value })} /></Field>
                  <Field label="Telefone / WhatsApp" error={err.phone}><input className="input" type="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
                  <Field label="Cor na agenda"><input type="color" className="input h-11 p-1" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></Field>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEdit(null)}>Cancelar</button>
              <button className="btn-primary" disabled={busy}>{busy && <Spinner className="h-4 w-4" />}Salvar</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
