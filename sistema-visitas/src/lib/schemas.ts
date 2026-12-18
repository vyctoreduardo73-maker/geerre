import { z } from 'zod';
import { isValidDocument, onlyDigits } from './validators';

const opt = z.string().trim().max(500).optional().nullable().transform((v) => (v ? v : null));
const optLong = z.string().trim().max(5000).optional().nullable().transform((v) => (v ? v : null));
const phone = z.string().trim().optional().nullable().transform((v) => (v ? onlyDigits(v) : null))
  .refine((v) => !v || (v.length >= 10 && v.length <= 13), 'Telefone inválido (informe DDD + número).');

export const clientSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome ou razão social.').max(200),
  document: z.string().trim().optional().nullable().transform((v) => (v ? onlyDigits(v) : null))
    .refine((v) => !v || isValidDocument(v), 'CPF ou CNPJ inválido.'),
  contactName: opt,
  phone,
  whatsapp: phone,
  email: z.string().trim().optional().nullable().transform((v) => (v ? v.toLowerCase() : null))
    .refine((v) => !v || z.email().safeParse(v).success, 'E-mail inválido.'),
  zipCode: z.string().trim().optional().nullable().transform((v) => (v ? onlyDigits(v) : null))
    .refine((v) => !v || v.length === 8, 'CEP deve ter 8 dígitos.'),
  state: z.string().trim().optional().nullable().transform((v) => (v ? v.toUpperCase() : null))
    .refine((v) => !v || /^[A-Z]{2}$/.test(v), 'UF inválida.'),
  city: opt, district: opt, street: opt, number: z.string().trim().max(20).optional().nullable().transform((v) => (v ? v : null)),
  complement: opt, reference: opt, notes: optLong,
  latitude: z.coerce.number().min(-90).max(90).optional().nullable().catch(null),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable().catch(null),
});

export const appointmentSchema = z.object({
  clientId: z.string().min(1, 'Selecione o cliente.'),
  employeeId: z.string().min(1, 'Selecione o responsável.'),
  startAt: z.coerce.date({ error: 'Data/horário de início inválido.' }),
  endAt: z.coerce.date({ error: 'Horário de término inválido.' }),
  type: z.string().trim().min(1, 'Selecione o tipo de visita.').max(80),
  address: z.string().trim().min(5, 'Informe o endereço da visita.').max(500),
  subject: z.string().trim().min(3, 'Informe o assunto ou motivo.').max(200),
  description: optLong,
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  notes: optLong,
}).refine((d) => d.endAt > d.startAt, { path: ['endAt'], message: 'O término deve ser depois do início.' });

export const userSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.').max(120),
  email: z.email('E-mail inválido.').transform((v) => v.trim().toLowerCase()),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']),
  password: z.string().optional().nullable(),
  active: z.boolean().default(true),
  // Perfil de funcionário (quem realiza visitas)
  isEmployee: z.boolean().default(true),
  phone,
  position: opt,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#3467f6'),
});

export const passwordRule = z.string().min(8, 'A senha deve ter pelo menos 8 caracteres.').max(100)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'A senha deve ter letras e números.');

export const settingsSchema = z.object({
  name: z.string().trim().min(2).max(150),
  document: opt,
  logo: z.string().max(400_000, 'Logotipo muito grande (máx. ~300 KB).').optional().nullable().refine((v) => !v || v.startsWith('data:image/'), 'Formato de imagem inválido.'),
  phone, whatsapp: phone,
  email: z.string().trim().optional().nullable().transform((v) => v || null).refine((v) => !v || z.email().safeParse(v).success, 'E-mail inválido.'),
  address: opt,
  openTime: z.string().regex(/^\d{2}:\d{2}$/),
  closeTime: z.string().regex(/^\d{2}:\d{2}$/),
  workDays: z.array(z.number().int().min(0).max(6)).min(1, 'Selecione ao menos um dia.'),
  defaultDuration: z.coerce.number().int().min(10).max(24 * 60),
  visitTypes: z.array(z.string().trim().min(1).max(80)).min(1, 'Informe ao menos um tipo de visita.'),
  statusColors: z.record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/)),
  reminderOffsets: z.array(z.coerce.number().int().min(5).max(7 * 24 * 60)).max(6),
  notifyEmail: z.boolean(),
  notifyWhatsapp: z.boolean(),
  timezone: z.string().refine((tz) => { try { new Intl.DateTimeFormat('pt-BR', { timeZone: tz }); return true; } catch { return false; } }, 'Fuso horário inválido.'),
});
