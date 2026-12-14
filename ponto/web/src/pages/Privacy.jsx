import { Download, ShieldCheck, Trash2 } from 'lucide-react';
import { api, download } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useAction, useLoad } from '../components/ui.jsx';

export default function Privacy() {
  const { me, refresh } = useAuth();
  const { data: term } = useLoad(() => api('/face/consent/term'));
  const [run, busy] = useAction();
  return (
    <>
      <PageHead title="Privacidade e proteção de dados (LGPD)" subtitle="Como seus dados pessoais e biométricos são tratados." />
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card card-pad stack">
          <h3><ShieldCheck size={16} /> Política de privacidade</h3>
          <p><b>Controlador:</b> a empresa empregadora. <b>Operador:</b> esta plataforma de ponto eletrônico.</p>
          <p><b>Finalidades:</b> controle de jornada (obrigação legal — CLT art. 74), prevenção a fraudes no registro e gestão de pessoal.</p>
          <p><b>Dados tratados:</b> identificação (nome, CPF, matrícula, contato), registros de ponto (data, hora, localização no momento da marcação), fotos de evidência e modelo biométrico facial (dado sensível — LGPD art. 5º, II e art. 11).</p>
          <p><b>Localização:</b> coletada <u>somente no momento do registro</u>. Não há rastreamento contínuo nem monitoramento fora do registro de ponto.</p>
          <p><b>Segurança:</b> dados biométricos, fotos e atestados são criptografados (AES-256-GCM); senhas com scrypt; comunicação via HTTPS; acesso restrito por perfil e trilha de auditoria imutável.</p>
          <p><b>Retenção:</b> registros de ponto pelo prazo legal trabalhista; fotos de evidência e tentativas bloqueadas pelos prazos definidos pela empresa; biometria até a revogação do consentimento ou o fim do vínculo.</p>
          <p><b>Seus direitos (art. 18):</b> confirmação e acesso, correção, anonimização, portabilidade, eliminação de dados tratados com consentimento, informação sobre compartilhamento e revogação do consentimento.</p>
        </div>
        <div className="stack">
          <div className="card card-pad stack">
            <h3>Meus dados</h3>
            <p className="muted">Baixe uma cópia de todos os seus dados pessoais mantidos pela plataforma (formato JSON).</p>
            <div><button className="btn" onClick={() => download('/privacy/my-data', 'meus-dados.json')}><Download /> Exportar meus dados</button></div>
          </div>
          {me.user.employee_id && <div className="card card-pad stack">
            <h3>Consentimento biométrico</h3>
            <p className="muted">Você pode revogar o consentimento a qualquer momento. Seu modelo facial será <b>excluído imediatamente</b> e o registro de ponto deverá ser feito por meio alternativo definido pela empresa.</p>
            <div><button className="btn btn-danger" disabled={busy} onClick={() => confirm('Revogar consentimento e excluir sua biometria facial?') && run(() => api('/face/consent/revoke', { method: 'POST', body: {} }), 'Biometria excluída e consentimento revogado.').then(refresh)}><Trash2 /> Revogar e excluir biometria</button></div>
          </div>}
          {term && <details className="card card-pad"><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Termo de consentimento biométrico (v{term.version})</summary><pre style={{ whiteSpace: 'pre-wrap', font: 'inherit', fontSize: 13 }}>{term.text}</pre></details>}
        </div>
      </div>
    </>
  );
}
