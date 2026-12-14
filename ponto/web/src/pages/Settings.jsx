import { useEffect, useState } from 'react';
import { Save, Upload } from 'lucide-react';
import { api, blobUrl } from '../lib/api.js';
import { PageHead, Loading, Alert, Field, useAction, Tabs } from '../components/ui.jsx';
import { maskCnpj } from '../lib/format.js';

const NOTIF = { late: 'Funcionário atrasado', missing_entry: 'Entrada não registrada', missing_exit: 'Saída não registrada', out_of_area: 'Tentativa fora da localização',
  face_failure: 'Falha no reconhecimento facial', pending_request: 'Solicitação de ajuste pendente', journey_exceeded: 'Jornada excedida', hour_bank: 'Banco de horas positivo/negativo' };
const MGR = { approve_requests: 'Aprovar solicitações de ajuste', approve_documents: 'Aprovar atestados e documentos', view_reports: 'Acessar relatórios', view_evidence: 'Ver fotos de evidência' };

export default function Settings() {
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('company');
  const [logo, setLogo] = useState(null);
  const [run, busy] = useAction();
  const load = () => api('/admin/settings').then((d) => { setS({ ...d, cnpj: maskCnpj(d.cnpj) }); if (d.has_logo) blobUrl('/admin/settings/logo').then(setLogo).catch(() => {}); }).catch(setError);
  useEffect(() => { load(); }, []);
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!s) return <Loading />;
  const set = (k, v) => setS((x) => ({ ...x, [k]: v }));
  const setJ = (k, sub, v) => setS((x) => ({ ...x, [k]: { ...x[k], [sub]: v } }));
  const num = (k) => ({ type: 'number', className: 'input', value: s[k], onChange: (e) => set(k, Number(e.target.value)) });
  const save = () => run(() => api('/admin/settings', { method: 'PUT', body: {
    name: s.name, cnpj: s.cnpj.replace(/\D/g, ''), address: s.address || null, phone: s.phone || null, email: s.email || null, timezone: s.timezone,
    late_tolerance_min: s.late_tolerance_min, entry_window_min: s.entry_window_min, allow_multiple_shifts: s.allow_multiple_shifts, allow_punch_day_off: s.allow_punch_day_off,
    overtime_rules: s.overtime_rules, hour_bank_rules: s.hour_bank_rules, manager_permissions: s.manager_permissions, notification_settings: s.notification_settings,
    face_threshold: Number(s.face_threshold), max_gps_accuracy_m: s.max_gps_accuracy_m, block_suspicious: s.block_suspicious, require_admin_2fa: s.require_admin_2fa,
    retention_evidence_days: s.retention_evidence_days, retention_attempts_days: s.retention_attempts_days, retention_logs_days: s.retention_logs_days,
  } }), 'Configurações salvas.').then(load);
  const uploadLogo = (file) => { const fd = new FormData(); fd.append('file', file); run(() => api('/admin/settings/logo', { method: 'POST', form: fd }), 'Logotipo atualizado.').then(load); };

  return (
    <>
      <PageHead title="Configurações da empresa"><button className="btn btn-primary" onClick={save} disabled={busy}><Save /> Salvar alterações</button></PageHead>
      <Tabs value={tab} onChange={setTab} tabs={[['company', 'Empresa'], ['journey', 'Jornada e horas'], ['security', 'Segurança'], ['notifications', 'Notificações'], ['managers', 'Permissões de gestores'], ['lgpd', 'Retenção (LGPD)']]} />
      <div className="card card-pad" style={{ maxWidth: 900 }}>
        {tab === 'company' && <div className="form-grid">
          <Field label="Nome da empresa"><input className="input" value={s.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="CNPJ"><input className="input" value={s.cnpj} onChange={(e) => set('cnpj', maskCnpj(e.target.value))} /></Field>
          <Field label="E-mail"><input className="input" value={s.email || ''} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Telefone"><input className="input" value={s.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="Endereço" className="full"><input className="input" value={s.address || ''} onChange={(e) => set('address', e.target.value)} /></Field>
          <Field label="Fuso horário" hint="Usado em todos os cálculos de jornada."><select className="input" value={s.timezone} onChange={(e) => set('timezone', e.target.value)}>
            {['America/Sao_Paulo', 'America/Manaus', 'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Cuiaba', 'America/Porto_Velho', 'America/Rio_Branco', 'America/Noronha', 'America/Boa_Vista', 'America/Campo_Grande', 'America/Araguaina', 'America/Bahia', 'America/Maceio'].map((z) => <option key={z}>{z}</option>)}</select></Field>
          <div className="field"><span>Logotipo</span><div className="row">{logo && <img src={logo} alt="Logotipo" style={{ height: 48, borderRadius: 6 }} />}
            <label className="btn"><Upload /> Enviar<input type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && uploadLogo(e.target.files[0])} /></label></div></div>
        </div>}
        {tab === 'journey' && <div className="form-grid">
          <Field label="Tolerância diária de atraso/variação (min)" hint="CLT art. 58 §1º: até 5 min por marcação, máx. 10 min diários."><input {...num('late_tolerance_min')} /></Field>
          <Field label="Antecedência máxima para entrada (min)"><input {...num('entry_window_min')} /></Field>
          <Field label="Adicional de hora extra — dias úteis (%)"><input type="number" className="input" value={s.overtime_rules.weekday_pct} onChange={(e) => setJ('overtime_rules', 'weekday_pct', Number(e.target.value))} /></Field>
          <Field label="Adicional — domingos e feriados (%)"><input type="number" className="input" value={s.overtime_rules.sunday_holiday_pct} onChange={(e) => setJ('overtime_rules', 'sunday_holiday_pct', Number(e.target.value))} /></Field>
          <Field label="Limite diário de horas extras (min)" hint="Acima disso, gera alerta de jornada excedida."><input type="number" className="input" value={s.overtime_rules.max_daily_overtime_min} onChange={(e) => setJ('overtime_rules', 'max_daily_overtime_min', Number(e.target.value))} /></Field>
          <Field label="Validade do banco de horas (meses)"><input type="number" className="input" value={s.hour_bank_rules.expiration_months} onChange={(e) => setJ('hour_bank_rules', 'expiration_months', Number(e.target.value))} /></Field>
          <label className="check full"><input type="checkbox" checked={s.hour_bank_rules.enabled} onChange={(e) => setJ('hour_bank_rules', 'enabled', e.target.checked)} />Banco de horas ativo (saldo acumulado de extras e débitos)</label>
          <label className="check full"><input type="checkbox" checked={s.allow_multiple_shifts} onChange={(e) => set('allow_multiple_shifts', e.target.checked)} />Permitir mais de um período (nova entrada após a saída no mesmo dia)</label>
          <label className="check full"><input type="checkbox" checked={s.allow_punch_day_off} onChange={(e) => set('allow_punch_day_off', e.target.checked)} />Permitir registro em folgas e feriados (contado como hora extra)</label>
        </div>}
        {tab === 'security' && <div className="form-grid">
          <Field label="Rigor do reconhecimento facial" hint="Distância máxima entre descritores. Menor = mais rigoroso (recomendado 0,40–0,50)."><input type="number" step="0.01" min="0.3" max="0.6" className="input" value={s.face_threshold} onChange={(e) => set('face_threshold', e.target.value)} /></Field>
          <Field label="Precisão mínima do GPS (m)" hint="Leituras com precisão pior que isso são recusadas."><input {...num('max_gps_accuracy_m')} /></Field>
          <label className="check full"><input type="checkbox" checked={s.block_suspicious} onChange={(e) => set('block_suspicious', e.target.checked)} />Bloquear registros com indícios de falsificação de GPS (caso contrário, aceita e sinaliza para revisão)</label>
          <label className="check full"><input type="checkbox" checked={s.require_admin_2fa} onChange={(e) => set('require_admin_2fa', e.target.checked)} />Exigir autenticação de dois fatores para administradores</label>
        </div>}
        {tab === 'notifications' && <div className="stack">{Object.entries(NOTIF).map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={s.notification_settings[k] !== false} onChange={(e) => setJ('notification_settings', k, e.target.checked)} />{l}</label>)}</div>}
        {tab === 'managers' && <div className="stack">{Object.entries(MGR).map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={!!s.manager_permissions[k]} onChange={(e) => setJ('manager_permissions', k, e.target.checked)} />{l}</label>)}
          <p className="subtle">Gestores sempre visualizam apenas os funcionários da própria equipe.</p></div>}
        {tab === 'lgpd' && <div className="form-grid">
          <Field label="Fotos de evidência (dias)" hint="Excluídas automaticamente após o prazo."><input {...num('retention_evidence_days')} /></Field>
          <Field label="Tentativas bloqueadas (dias)"><input {...num('retention_attempts_days')} /></Field>
          <Field label="Registros de acesso (dias)" hint="Mínimo de 1 ano."><input {...num('retention_logs_days')} /></Field>
          <div className="full"><Alert tone="info">Registros de ponto e a trilha de auditoria são mantidos pelo prazo legal trabalhista (mín. 5 anos) e não são apagados automaticamente. Templates biométricos são eliminados na revogação do consentimento ou na anonimização do ex-funcionário.</Alert></div>
        </div>}
      </div>
    </>
  );
}
