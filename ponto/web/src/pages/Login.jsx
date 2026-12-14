import { useEffect, useState } from 'react';
import { ScanFace, MapPin, ShieldCheck, FileBarChart, Lock, Smartphone } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Field, Spinner } from '../components/ui.jsx';

export default function Login() {
  const { me, refresh } = useAuth();
  const stage = me?.stage;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(null);

  useEffect(() => {
    if (stage === 'mfa_setup' && !setup) api('/auth/mfa/setup', { method: 'POST' }).then(setSetup).catch((e) => setError(e.message));
  }, [stage, setup]);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      if (!stage) await api('/auth/login', { method: 'POST', body: { email, password } });
      else if (stage === 'mfa') await api('/auth/mfa/verify', { method: 'POST', body: { code } });
      else if (stage === 'mfa_setup') await api('/auth/mfa/enable', { method: 'POST', body: { code } });
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  };
  const cancel = async () => { await api('/auth/logout', { method: 'POST' }); setSetup(null); setCode(''); await refresh(); };

  return (
    <div className="auth">
      <section className="auth-side">
        <div className="row" style={{ color: '#fff', fontWeight: 700, fontSize: 18 }}>
          <div className="brand-mark"><ScanFace size={19} color="#fff" /></div> Ponto Facial
        </div>
        <div>
          <h1>Controle de ponto com reconhecimento facial e cerca geográfica.</h1>
          <ul>
            <li><ScanFace />Identificação facial com prova de vida</li>
            <li><MapPin />Registro somente dentro dos locais autorizados</li>
            <li><ShieldCheck />Detecção de fraudes, trilha de auditoria e LGPD</li>
            <li><FileBarChart />Espelho de ponto, banco de horas e relatórios</li>
          </ul>
        </div>
        <small style={{ opacity: 0.7 }}>Dados biométricos tratados conforme a LGPD (Lei 13.709/2018).</small>
      </section>
      <section className="auth-form">
        <form className="auth-card card card-pad stack" onSubmit={submit} style={{ padding: 28 }}>
          {!stage && <>
            <div><h1>Entrar</h1><p className="muted" style={{ marginTop: 4 }}>Acesse com seu e-mail corporativo.</p></div>
            {error && <Alert tone="bad">{error}</Alert>}
            <Field label="E-mail"><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Senha"><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : 'Entrar'}</button>
            <p className="subtle">Esqueceu a senha? Solicite a redefinição ao administrador da sua empresa.</p>
          </>}
          {stage === 'mfa' && <>
            <div className="row"><Smartphone /><h1>Verificação em duas etapas</h1></div>
            <p className="muted">Digite o código de 6 dígitos do seu aplicativo autenticador.</p>
            {error && <Alert tone="bad">{error}</Alert>}
            <Field label="Código"><input className="input mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || code.length !== 6}>Verificar</button>
            <button type="button" className="btn btn-ghost" onClick={cancel}>Voltar</button>
          </>}
          {stage === 'mfa_setup' && <>
            <div className="row"><Lock /><h1>Ative a autenticação em 2 fatores</h1></div>
            <p className="muted">Administradores devem usar 2FA. Escaneie o QR Code com Google Authenticator, Microsoft Authenticator ou similar e informe o código gerado.</p>
            {error && <Alert tone="bad">{error}</Alert>}
            {setup ? <div style={{ textAlign: 'center' }}><img src={setup.qr} alt="QR Code para o autenticador" width={200} height={200} style={{ background: '#fff', borderRadius: 8 }} />
              <div className="subtle mono" style={{ wordBreak: 'break-all' }}>{setup.secret}</div></div> : <Spinner />}
            <Field label="Código de verificação"><input className="input mono" inputMode="numeric" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || code.length !== 6}>Ativar e entrar</button>
            <button type="button" className="btn btn-ghost" onClick={cancel}>Cancelar</button>
          </>}
        </form>
      </section>
    </div>
  );
}
