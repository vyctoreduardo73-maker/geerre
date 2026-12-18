import { prisma } from '@/lib/prisma';
import { route, body, clientIp } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { settingsSchema } from '@/lib/schemas';
import { audit } from '@/lib/audit';
import { emailConfigured, whatsappConfigured } from '@/lib/channels';

export const GET = route(async () => {
  const u = await requireUser(['ADMIN']);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: u.companyId } });
  return { company, channels: { email: emailConfigured(), whatsapp: whatsappConfigured() } };
});

export const PUT = route(async (req) => {
  const u = await requireUser(['ADMIN']);
  const d = settingsSchema.parse(await body(req));
  const visitTypes = [...new Set(d.visitTypes)];
  const reminderOffsets = [...new Set(d.reminderOffsets)].sort((a, b) => b - a);
  const company = await prisma.company.update({ where: { id: u.companyId }, data: { ...d, visitTypes, reminderOffsets } });
  await audit(u, 'UPDATE', 'Settings', u.companyId, { ...d, logo: d.logo ? '(imagem)' : null }, clientIp(req));
  return company;
});
