// Solicitação de redefinição de senha. A resposta é sempre a mesma, exista ou não o e-mail.
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { route, body, clientIp, rateLimit } from '@/lib/api';
import { createResetToken, appUrl } from '@/lib/reset';
import { emailConfigured, sendEmail } from '@/lib/channels';
import { audit } from '@/lib/audit';

const schema = z.object({ email: z.string().trim().toLowerCase().max(200) });

export const POST = route(async (req) => {
  const ip = clientIp(req) ?? 'local';
  rateLimit(`forgot:${ip}`, 10, 60 * 60_000);
  const { email } = schema.parse(await body(req));
  rateLimit(`forgot:${email}`, 3, 60 * 60_000);
  const user = await prisma.user.findUnique({ where: { email }, include: { company: { select: { name: true } } } });
  if (user?.active && emailConfigured()) {
    const token = await createResetToken(user.id, 1);
    const link = `${appUrl(req)}/redefinir-senha?token=${token}`;
    await sendEmail(user.email, `Redefinição de senha - ${user.company.name}`,
      `Olá, ${user.name}.\n\nRecebemos um pedido para redefinir sua senha. Para criar uma nova senha, acesse o link abaixo (válido por 1 hora):\n\n${link}\n\nSe você não fez este pedido, ignore este e-mail. Sua senha atual continua valendo.`);
    await audit({ id: user.id, name: user.name, companyId: user.companyId }, 'PASSWORD_RESET_REQUEST', 'User', user.id, null, ip);
  }
  return { ok: true, emailEnabled: emailConfigured() };
});
