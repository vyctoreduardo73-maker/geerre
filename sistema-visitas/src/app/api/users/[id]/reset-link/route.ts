// Administrador gera um link de redefinição (válido por 24 h) para enviar ao usuário
import { prisma } from '@/lib/prisma';
import { route, clientIp } from '@/lib/api';
import { ApiError, requireUser } from '@/lib/auth';
import { createResetToken, appUrl } from '@/lib/reset';
import { audit } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const u = await requireUser(['ADMIN']);
  const { id } = await params;
  const target = await prisma.user.findFirst({ where: { id, companyId: u.companyId } });
  if (!target) throw new ApiError(404, 'Usuário não encontrado.');
  if (!target.active) throw new ApiError(400, 'Ative o usuário antes de gerar o link.');
  const token = await createResetToken(id, 24);
  await audit(u, 'PASSWORD_RESET_LINK', 'User', id, { email: target.email }, clientIp(req));
  return { link: `${appUrl(req)}/redefinir-senha?token=${token}`, expiresInHours: 24 };
});
