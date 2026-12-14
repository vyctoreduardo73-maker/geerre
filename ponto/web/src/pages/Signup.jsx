import { useEffect, useState } from 'react';
import { ScanFace, Building2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Field, Spinner, Loading } from '../components/ui.jsx';

const maskCpfInput = (v) => v.replace(/\D/g, '').slice(0, 11)
  .replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');

/** Autocadastro do funcionário pelo QR Code da empresa. */
export default function Signup({ token }) {
  const { refresh } = useAuth();
  const [company, setCompany] = useState(undefined);
  const [loadErr, setLoadErr] = useState('');
  const [f, setF] = useState({ full_name: '', cpf: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    api(`/public/invite/${encodeURIComponent(token)}`).then((r) => setCompany(r.company)).catch((e) => { setCompany(null); setLoadErr(e.message); });
  }, [token]);

  const submit = async (e) => {
    e.preventDefault(); setError('');
    if (f.password !== f.confirm) { setError('As senhas não são iguais.'); return; }
    setBusy(true);
    try {
      await api(`/public/invite/${encodeURIComponent(token)}/signup`, { method: 'POST', body: { full_name: f.full_name, cpf: f.cpf, email: f.email, password: f.password } });
      window.history.replaceState(null, '', '/ponto');
      await refresh();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  if (company === undefined) return <Loading />;
  return (
    <div className="signup">
      <form className="card card-pad stack signup-card" onSubmit={submit}>
        <div className="row" style={{ gap: 10 }}>
          <div className="brand-mark"><ScanFace size={19} color="#fff" /></div>
          <b style={{ fontSize: 18 }}>Ponto Facial</b>
        </div>
        {!company ? (
          <>
            <Alert tone="bad" title="QR Code inválido">{loadErr}</Alert>
            <a className="btn" href="/">Ir para o login</a>
          </>
        ) : (
          <>
            <div className="signup-company"><Building2 size={18} /> <span>Cadastro na empresa<br /><b>{company}</b></span></div>
            <p className="muted" style={{ margin: 0 }}>Preencha seus dados e crie sua senha. Depois é só cadastrar o rosto e bater o ponto.</p>
            {error && <Alert tone="bad">{error}</Alert>}
            <Field label="Nome completo"><input className="input" required autoComplete="name" value={f.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
            <Field label="CPF"><input className="input" required inputMode="numeric" placeholder="000.000.000-00" value={f.cpf} onChange={(e) => set('cpf', maskCpfInput(e.target.value))} /></Field>
            <Field label="E-mail"><input className="input" type="email" required autoComplete="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="Crie uma senha" hint="Mínimo de 8 caracteres, com letras e números."><input className="input" type="password" required autoComplete="new-password" minLength={8} value={f.password} onChange={(e) => set('password', e.target.value)} /></Field>
            <Field label="Repita a senha"><input className="input" type="password" required autoComplete="new-password" value={f.confirm} onChange={(e) => set('confirm', e.target.value)} /></Field>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? <Spinner /> : 'Criar meu acesso'}</button>
            <p className="subtle" style={{ margin: 0 }}>Já tem acesso? <a href="/">Entrar</a></p>
          </>
        )}
      </form>
    </div>
  );
}
