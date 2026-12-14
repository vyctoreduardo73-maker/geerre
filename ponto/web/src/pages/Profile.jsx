import { useState } from 'react';
import { KeyRound, ShieldCheck, Monitor, ScanFace } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Field, useAction, Alert, Badge, Tabs, Spinner } from '../components/ui.jsx';
import FaceEnroll from '../components/FaceEnroll.jsx';
import { ROLE_LABELS, fmtDateTime } from '../lib/format.js';

export default function Profile() {
  const { me, refresh } = useAuth();
  const [tab, setTab] = useState('security');
  return (
    <>
      <PageHead title="Meu perfil e segurança" subtitle={`${me.user.name} · ${me.user.email} · ${ROLE_LABELS[me.user.role]}`} />
      <Tabs value={tab} onChange={setTab} tabs={[['security', 'Senha e 2FA'], ['sessions', 'Sessões ativas'], ...(me.user.employee_id ? [['face', 'Cadastro facial']] : [])]} />
      {tab === 'security' && <div className="grid g2" style={{ alignItems: 'start' }}><PasswordCard onDone={refresh} /><TwoFactorCard enabled={me.user.totp_enabled} onDone={refresh} /></div>}
      {tab === 'sessions' && <Sessions />}
      {tab === 'face' && <FaceEnroll self employeeId={me.user.employee_id} onDone={refresh} />}
    </>
  );
}

function PasswordCard({ onDone }) {
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [run, busy] = useAction();
  const mismatch = f.confirm && f.next !== f.confirm;
  return (
    <div className="card card-pad stack">
      <h3><KeyRound size={16} /> Alterar senha</h3>
      <Field label="Senha atual"><input type="password" className="input" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
      <Field label="Nova senha" hint="Mínimo de 8 caracteres, com letras e números."><input type="password" className="input" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
      <Field label="Confirmar nova senha"><input type="password" className="input" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
      {mismatch && <Alert tone="warn">As senhas não conferem.</Alert>}
      <div><button className="btn btn-primary" disabled={busy || !f.current || !f.next || mismatch} onClick={() => run(() => api('/auth/password', { method: 'POST', body: { current: f.current, next: f.next } }), 'Senha alterada. Outras sessões foram encerradas.').then(() => { setF({ current: '', next: '', confirm: '' }); onDone(); })}>Alterar senha</button></div>
    </div>
  );
}

function TwoFactorCard({ enabled, onDone }) {
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [run, busy] = useAction();
  return (
    <div className="card card-pad stack">
      <div className="row between"><h3><ShieldCheck size={16} /> Autenticação em dois fatores</h3>{enabled ? <Badge tone="b-good">Ativa</Badge> : <Badge>Inativa</Badge>}</div>
      <p className="muted">Proteja sua conta com um código gerado no celular (Google Authenticator, Microsoft Authenticator, Authy…).</p>
      {!enabled && !setup && <div><button className="btn btn-primary" onClick={() => run(() => api('/auth/mfa/setup', { method: 'POST' })).then(setSetup)}>Configurar 2FA</button></div>}
      {!enabled && setup && <>
        <div style={{ textAlign: 'center' }}><img src={setup.qr} alt="QR Code 2FA" width={180} style={{ background: '#fff', borderRadius: 8 }} /><div className="mono subtle" style={{ wordBreak: 'break-all' }}>{setup.secret}</div></div>
        <Field label="Código de 6 dígitos"><input className="input mono" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
        <div><button className="btn btn-primary" disabled={busy || code.length !== 6} onClick={() => run(() => api('/auth/mfa/enable', { method: 'POST', body: { code } }), '2FA ativado.').then(onDone)}>Ativar</button></div>
      </>}
      {enabled && <>
        <Field label="Confirme sua senha para desativar"><input type="password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <div><button className="btn btn-danger" disabled={busy || !pw} onClick={() => run(() => api('/auth/mfa/disable', { method: 'POST', body: { password: pw } }), '2FA desativado.').then(onDone)}>Desativar 2FA</button></div>
      </>}
    </div>
  );
}

function Sessions() {
  const { data, loading, reload } = useLoad(() => api('/auth/sessions'));
  const [run] = useAction();
  if (loading && !data) return <Spinner />;
  return (
    <div className="card table-wrap"><table className="table"><thead><tr><th>Dispositivo</th><th>IP</th><th>Início</th><th>Última atividade</th><th /></tr></thead>
      <tbody>{data.map((s) => <tr key={s.id}><td className="wrap"><Monitor size={14} /> {s.user_agent?.slice(0, 90)}</td><td className="mono">{s.ip}</td><td>{fmtDateTime(s.created_at)}</td><td>{fmtDateTime(s.last_seen_at)}</td>
        <td className="actions">{s.current ? <Badge tone="b-info">Esta sessão</Badge> : <button className="btn btn-sm" onClick={() => run(() => api(`/auth/sessions/${s.id}`, { method: 'DELETE' }), 'Sessão encerrada.').then(reload)}>Encerrar</button>}</td></tr>)}</tbody></table></div>
  );
}

export { ScanFace };
