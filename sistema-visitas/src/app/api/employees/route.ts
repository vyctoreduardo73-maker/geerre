import { prisma } from '@/lib/prisma';
import { route } from '@/lib/api';
import { isStaff, requireUser } from '@/lib/auth';

// Lista de funcionários (para formulários e acompanhamento). Funcionário vê apenas a si mesmo.
export const GET = route(async (req) => {
  const u = await requireUser();
  const sp = new URL(req.url).searchParams;
  const withStats = sp.get('stats') === '1' && isStaff(u);
  const employees = await prisma.employee.findMany({
    where: { companyId: u.companyId, ...(isStaff(u) ? {} : { id: u.employeeId ?? '__none__' }), ...(sp.get('all') === '1' ? {} : { active: true }) },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, phone: true, position: true, color: true, active: true, user: { select: { email: true, role: true } } },
  });
  if (!withStats) return employees;
  const from = sp.get('from') ? new Date(sp.get('from')!) : new Date(Date.now() - 30 * 86400000);
  const to = sp.get('to') ? new Date(sp.get('to')!) : new Date(Date.now() + 30 * 86400000);
  const grouped = await prisma.appointment.groupBy({
    by: ['employeeId', 'status'],
    where: { companyId: u.companyId, startAt: { gte: from, lt: to } },
    _count: { _all: true },
  });
  return employees.map((e) => {
    const rows = grouped.filter((g) => g.employeeId === e.id);
    const by = Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
    const total = rows.reduce((s, r) => s + r._count._all, 0);
    return { ...e, stats: { total, ...by } };
  });
});
