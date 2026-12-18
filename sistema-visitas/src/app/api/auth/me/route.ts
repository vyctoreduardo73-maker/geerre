import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const GET = route(async () => {
  const u = await requireUser();
  const company = await prisma.company.findUnique({
    where: { id: u.companyId },
    select: { id: true, name: true, logo: true, visitTypes: true, statusColors: true, defaultDuration: true, openTime: true, closeTime: true, workDays: true, reminderOffsets: true, timezone: true },
  });
  const unread = await prisma.notification.count({ where: { userId: u.id, readAt: null } });
  return { user: u, company, unread };
});
