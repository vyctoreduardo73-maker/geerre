import { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api.js';
import FaceCapture from './FaceCapture.jsx';
import { Alert, Spinner, useToast } from './ui.jsx';

/** Termo LGPD + cadastro/atualização facial com prova de vida */
export default function FaceEnroll({ employeeId, self = false, onDone }) {
  const toast = useToast();
  const [term, setTerm] = useState(null);
  const [status, setStatus] = useState(null);
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([api('/face/consent/term'), api(`/face/status${self ? '' : `/${employeeId}`}`)]);
    setTerm(t); setStatus(s);
  }, [employeeId, self]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  const giveConsent = async () => {
    setError('');
    try {
      await api('/face/consent', { method: 'POST', body: { accept: true, employee_id: self ? undefined : employeeId } });
      await load();
    } catch (e) { setError(e.message); }
  };

  const capture = useCallback(async (face) => {
    setError('');
    try {
      const r = await api('/face/enroll', { method: 'POST', body: { ...face, employee_id: self ? undefined : employeeId } });
      setDone(true);
      toast(r.updated ? 'Cadastro facial atualizado.' : 'Cadastro facial concluído.', 'success');
      onDone?.();
    } catch (e) { setError(e.message); }
  }, [employeeId, self, onDone, toast]);

  if (!status) return error ? <Alert tone="bad">{error}</Alert> : <Spinner />;
  if (done) return <Alert tone="good" title="Biometria cadastrada">O cadastro facial foi salvo com segurança (criptografado).</Alert>;

  if (!status.consent) {
    return (
      <div className="card card-pad stack" style={{ maxWidth: 760 }}>
        <h3><ShieldCheck size={16} /> Termo de consentimento — dados biométricos (LGPD)</h3>
        <pre style={{ whiteSpace: 'pre-wrap', font: 'inherit', fontSize: 13, background: 'var(--surface-2)', padding: 14, borderRadius: 10, maxHeight: 300, overflow: 'auto', margin: 0 }}>{term?.text}</pre>
        <label className="check"><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
          <span>{self ? 'Li e concordo com o tratamento dos meus dados biométricos para a finalidade descrita.' : 'Confirmo que o funcionário leu o termo e manifestou consentimento presencialmente.'}</span></label>
        {error && <Alert tone="bad">{error}</Alert>}
        <div><button className="btn btn-primary" disabled={!accept} onClick={giveConsent}>Aceitar e continuar</button></div>
      </div>
    );
  }
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card card-pad"><FaceCapture purpose="enroll" onCapture={capture} actionLabel={status.enrolled ? 'Atualizar cadastro facial' : 'Iniciar cadastro facial'} /></div>
      <div className="card card-pad stack">
        <h3>{status.enrolled ? 'Atualizar cadastro facial' : 'Cadastro facial'}</h3>
        {status.enrolled && <Alert tone="info">Já existe um cadastro ativo. {self ? 'Para atualizar, seu rosto precisa corresponder ao cadastro atual.' : 'O novo cadastro substituirá o atual.'}</Alert>}
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
          <li>Fique em local bem iluminado, sem luz forte atrás de você.</li>
          <li>Retire óculos escuros, boné ou máscara.</li>
          <li>Siga as ações solicitadas (virar o rosto para os lados e sorrir) — elas comprovam que é uma pessoa real.</li>
          <li>Fotos, telas e vídeos são recusados; tentativas são registradas.</li>
        </ul>
        {error && <Alert tone="bad">{error}</Alert>}
        <p className="subtle"><CheckCircle2 size={12} /> Apenas um modelo matemático criptografado é armazenado.</p>
      </div>
    </div>
  );
}
