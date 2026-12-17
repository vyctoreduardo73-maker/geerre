const TZ = process.env.APP_TIMEZONE || 'America/Sao_Paulo';
export function fmtDateTime(d: Date) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(d);
}
export function fmtTime(d: Date) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, timeStyle: 'short' }).format(d);
}
