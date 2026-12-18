import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const toDate = (d: string | Date) => (typeof d === 'string' ? parseISO(d) : d);
export const fDate = (d: string | Date) => format(toDate(d), 'dd/MM/yyyy');
export const fTime = (d: string | Date) => format(toDate(d), 'HH:mm');
export const fDateTime = (d: string | Date) => format(toDate(d), "dd/MM/yyyy 'às' HH:mm");
export const fLong = (d: string | Date) => {
  const x = toDate(d);
  return format(x, x.getFullYear() === new Date().getFullYear() ? "EEEE, d 'de' MMMM" : "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR });
};
export const fMonth = (d: Date) => format(d, "MMMM 'de' yyyy", { locale: ptBR });
export const fmt = (d: Date, f: string) => format(d, f, { locale: ptBR });
// Valores para <input type="date"> e <input type="time"> no horário local
export const toDateInput = (d: Date) => format(d, 'yyyy-MM-dd');
export const toTimeInput = (d: Date) => format(d, 'HH:mm');
export const combine = (date: string, time: string) => new Date(`${date}T${time}:00`);
export function relative(d: string | Date) {
  const diff = (Date.now() - toDate(d).getTime()) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  if (diff < 7 * 86400) return `há ${Math.floor(diff / 86400)} d`;
  return fDate(d);
}
