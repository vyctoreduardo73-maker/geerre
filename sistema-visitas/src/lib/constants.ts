// Constantes compartilhadas entre servidor e navegador
export const STATUSES = ['SCHEDULED', 'CONFIRMED', 'EN_ROUTE', 'IN_PROGRESS', 'COMPLETED', 'NOT_DONE', 'RESCHEDULED', 'CANCELED'] as const;
export type Status = (typeof STATUSES)[number];
export type DisplayStatus = Status | 'LATE';

export const STATUS_LABEL: Record<DisplayStatus, string> = {
  SCHEDULED: 'Agendada',
  CONFIRMED: 'Confirmada',
  EN_ROUTE: 'Em deslocamento',
  IN_PROGRESS: 'Em andamento',
  COMPLETED: 'Concluída',
  NOT_DONE: 'Não realizada',
  RESCHEDULED: 'Reagendada',
  CANCELED: 'Cancelada',
  LATE: 'Atrasada',
};

// Grupo de cor usado no calendário (cores configuráveis por empresa)
export type ColorGroup = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELED' | 'LATE';
export const COLOR_GROUP_LABEL: Record<ColorGroup, string> = {
  SCHEDULED: 'Agendada / Confirmada / Reagendada',
  IN_PROGRESS: 'Em deslocamento / Em andamento',
  COMPLETED: 'Concluída',
  CANCELED: 'Cancelada / Não realizada',
  LATE: 'Atrasada',
};
export const DEFAULT_COLORS: Record<ColorGroup, string> = {
  SCHEDULED: '#2563eb',
  IN_PROGRESS: '#eab308',
  COMPLETED: '#16a34a',
  CANCELED: '#dc2626',
  LATE: '#f97316',
};

// Status em que a visita ainda não começou
export const OPEN_STATUSES: Status[] = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'];
// Status que ocupam a agenda do funcionário (para conflito)
export const BLOCKING_STATUSES: Status[] = ['SCHEDULED', 'CONFIRMED', 'EN_ROUTE', 'IN_PROGRESS', 'RESCHEDULED', 'COMPLETED'];
export const FINAL_STATUSES: Status[] = ['COMPLETED', 'NOT_DONE', 'CANCELED'];

export function displayStatus(status: string, startAt: string | Date, now = new Date()): DisplayStatus {
  if (OPEN_STATUSES.includes(status as Status) && new Date(startAt).getTime() < now.getTime()) return 'LATE';
  return status as Status;
}

export function colorGroup(ds: DisplayStatus): ColorGroup {
  switch (ds) {
    case 'LATE': return 'LATE';
    case 'EN_ROUTE':
    case 'IN_PROGRESS': return 'IN_PROGRESS';
    case 'COMPLETED': return 'COMPLETED';
    case 'CANCELED':
    case 'NOT_DONE': return 'CANCELED';
    default: return 'SCHEDULED';
  }
}

export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export const PRIORITY_LABEL: Record<string, string> = { LOW: 'Baixa', NORMAL: 'Normal', HIGH: 'Alta', URGENT: 'Urgente' };

export const ROLE_LABEL: Record<string, string> = { ADMIN: 'Administrador', MANAGER: 'Gerente', EMPLOYEE: 'Funcionário' };

export const RESULT_LABEL: Record<string, string> = { SUCCESS: 'Concluída com sucesso', PARTIAL: 'Parcialmente concluída', FAILED: 'Sem sucesso' };

export const UF = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
