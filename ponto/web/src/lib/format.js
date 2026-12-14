export const fmtDate = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—');
export const fmtDateTime = (ts, tz = 'America/Sao_Paulo') => (ts ? new Date(ts).toLocaleString('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }) : '—');
export const fmtTime = (ts, tz = 'America/Sao_Paulo') => (ts ? new Date(ts).toLocaleTimeString('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }) : '—');
export const hhmm = (min) => {
  if (min === null || min === undefined || Number.isNaN(min)) return '—';
  const s = min < 0 ? '-' : '';
  const a = Math.abs(Math.round(min));
  return `${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
};
export const hours = (min) => `${(Math.round((min || 0) / 6) / 10).toLocaleString('pt-BR')} h`;
export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const weekday = (d) => WEEKDAYS[new Date(`${d}T12:00:00Z`).getUTCDay()];
export const ROLE_LABELS = { superadmin: 'Administrador geral', company_admin: 'Administrador da empresa', manager: 'Gestor', employee: 'Funcionário', kiosk: 'Terminal (quiosque)' };
export const PUNCH_LABELS = { entry: 'Entrada', break_out: 'Saída para intervalo', break_in: 'Retorno do intervalo', exit: 'Saída' };
export const CATEGORY_LABELS = {
  missing_entry: 'Esqueceu de registrar entrada', missing_exit: 'Esqueceu de registrar saída', missing_break: 'Esqueceu de registrar intervalo',
  gps: 'Problema com GPS', camera: 'Problema com câmera', face: 'Erro no reconhecimento facial', connection: 'Problema de conexão', wrong_punch: 'Registro incorreto', other: 'Outro motivo',
};
export const STATUS_LABELS = { pending: 'Pendente', approved: 'Aprovada', rejected: 'Reprovada', info_requested: 'Aguardando informações', cancelled: 'Cancelada' };
export const STATUS_TONE = { pending: 'b-warn', approved: 'b-good', rejected: 'b-bad', info_requested: 'b-info', cancelled: '' };
export const DOC_KINDS = { medical: 'Atestado médico', justification: 'Justificativa', adjustment: 'Comprovante de ajuste', other: 'Outro' };
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
export const maskCpf = (v) => String(v || '').replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
export const maskCnpj = (v) => String(v || '').replace(/\D/g, '').slice(0, 14).replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
