// Formatação de datas no fuso horário da empresa (padrão: APP_TIMEZONE ou America/Sao_Paulo)
const DEFAULT_TZ = process.env.APP_TIMEZONE || 'America/Sao_Paulo';
const safe = (tz?: string | null) => { try { if (tz) { new Intl.DateTimeFormat('pt-BR', { timeZone: tz }); return tz; } } catch { /* inválido */ } return DEFAULT_TZ; };
export function fmtDateTime(d: Date, tz?: string | null) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: safe(tz), dateStyle: 'short', timeStyle: 'short' }).format(d);
}
export function fmtTime(d: Date, tz?: string | null) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: safe(tz), timeStyle: 'short' }).format(d);
}
export const isValidTimezone = (tz: string) => { try { new Intl.DateTimeFormat('pt-BR', { timeZone: tz }); return true; } catch { return false; } };
