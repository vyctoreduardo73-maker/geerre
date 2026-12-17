// Dados iniciais de demonstração. Execute: npm run db:seed
// Senhas padrão (troque após o primeiro acesso!):
//   admin@empresa.com / Admin@123   gerente@empresa.com / Gerente@123
//   carlos@empresa.com / Func@1234  ana@empresa.com / Func@1234
import { PrismaClient, type VisitStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (await prisma.user.findUnique({ where: { email: 'admin@empresa.com' } })) {
    console.log('Seed já aplicado. Nada a fazer.');
    return;
  }
  const company = await prisma.company.create({
    data: { name: 'Empresa Demonstração', phone: '94991234567', email: 'contato@empresa.com', address: 'Rua Principal, 100 - Centro - Parauapebas/PA' },
  });
  const hash = (p: string) => bcrypt.hash(p, 12);
  const mk = async (name: string, email: string, password: string, role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE', position: string, color: string, phone: string, isEmployee = true) =>
    prisma.user.create({
      data: {
        companyId: company.id, name, email, role, passwordHash: await hash(password),
        employee: isEmployee ? { create: { companyId: company.id, name, position, color, phone } } : undefined,
      },
      include: { employee: true },
    });
  const admin = await mk('Administrador', 'admin@empresa.com', 'Admin@123', 'ADMIN', 'Administrador', '#334155', '94990000001', false);
  const gerente = await mk('Mariana Souza', 'gerente@empresa.com', 'Gerente@123', 'MANAGER', 'Gerente de operações', '#7c3aed', '94990000002');
  const carlos = await mk('Carlos Pereira', 'carlos@empresa.com', 'Func@1234', 'EMPLOYEE', 'Técnico de campo', '#0ea5e9', '94990000003');
  const ana = await mk('Ana Lima', 'ana@empresa.com', 'Func@1234', 'EMPLOYEE', 'Consultora comercial', '#db2777', '94990000004');

  const clientsData = [
    { name: 'Supermercado Bom Preço Ltda', document: '11222333000181', contactName: 'João Silva', phone: '94988887777', whatsapp: '94988887777', email: 'compras@bompreco.com', zipCode: '68515000', state: 'PA', city: 'Parauapebas', district: 'Centro', street: 'Rua A', number: '120' },
    { name: 'Clínica Vida & Saúde', document: '45723174000110', contactName: 'Dra. Paula Reis', phone: '94981112222', whatsapp: '94981112222', email: 'adm@vidaesaude.com', zipCode: '68515000', state: 'PA', city: 'Parauapebas', district: 'Rio Verde', street: 'Av. dos Ipês', number: '45' },
    { name: 'Maria Oliveira', document: '52998224725', contactName: 'Maria Oliveira', phone: '94982223333', whatsapp: '94982223333', email: 'maria@email.com', zipCode: '68501000', state: 'PA', city: 'Marabá', district: 'Nova Marabá', street: 'Folha 28, Quadra 10', number: '7', reference: 'Próximo à praça' },
    { name: 'Construtora Horizonte S/A', document: '04252011000110', contactName: 'Eng. Roberto', phone: '94983334444', email: 'obras@horizonte.com', zipCode: '68515000', state: 'PA', city: 'Parauapebas', district: 'Cidade Jardim', street: 'Rua das Palmeiras', number: '900' },
    { name: 'Escola Saber Mais', document: '60701190000104', contactName: 'Coord. Lúcia', phone: '94984445555', whatsapp: '94984445555', zipCode: '68515000', state: 'PA', city: 'Parauapebas', district: 'Beira Rio', street: 'Rua 10', number: '33' },
    { name: 'Pedro Santos', document: '11144477735', contactName: 'Pedro Santos', phone: '94985556666', whatsapp: '94985556666', zipCode: '68501000', state: 'PA', city: 'Marabá', district: 'Cidade Nova', street: 'Av. Brasil', number: '1500' },
  ];
  const clients: Awaited<ReturnType<typeof prisma.client.create>>[] = [];
  for (const c of clientsData) clients.push(await prisma.client.create({ data: { ...c, companyId: company.id } }));

  const types = ['Visita comercial', 'Visita técnica', 'Manutenção', 'Instalação', 'Retorno', 'Vistoria'];
  const emps = [gerente.employee!, carlos.employee!, ana.employee!];
  const addr = (c: (typeof clients)[number]) => `${c.street}, ${c.number} - ${c.district} - ${c.city}/${c.state}`;

  // Visitas distribuídas entre -20 e +14 dias
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let i = 0;
  for (let day = -20; day <= 14; day++) {
    const date = new Date(today.getTime() + day * 86400000);
    if (date.getDay() === 0) continue;
    const perDay = day === 0 ? 3 : (Math.abs(day) % 3) + 1;
    for (let k = 0; k < perDay; k++) {
      const emp = emps[(i + k) % emps.length];
      const client = clients[(i * 7 + k) % clients.length];
      const start = new Date(date);
      start.setHours(8 + k * 3, k % 2 ? 30 : 0);
      const end = new Date(start.getTime() + 60 * 60000);
      let status: VisitStatus = 'SCHEDULED';
      if (day < 0) status = i % 9 === 0 ? 'CANCELED' : i % 7 === 0 ? 'NOT_DONE' : i % 11 === 0 ? 'SCHEDULED' : 'COMPLETED';
      if (day === 0) status = k === 0 ? 'COMPLETED' : k === 1 ? 'CONFIRMED' : 'SCHEDULED';
      if (day > 0 && i % 4 === 0) status = 'CONFIRMED';
      const type = types[i % types.length];
      const a = await prisma.appointment.create({
        data: {
          companyId: company.id, clientId: client.id, employeeId: emp.id, createdById: admin.id, startAt: start, endAt: end, type, address: addr(client),
          subject: `${type} - ${client.name.split(' ')[0]}`, description: 'Atendimento agendado pelo sistema.', priority: i % 5 === 0 ? 'HIGH' : 'NORMAL', status,
          createdAt: new Date(start.getTime() - 3 * 86400000),
        },
      });
      await prisma.visitHistory.create({ data: { appointmentId: a.id, userId: admin.id, userName: admin.name, action: 'Agendamento criado', toStatus: 'SCHEDULED', createdAt: new Date(start.getTime() - 3 * 86400000) } });
      if (status === 'COMPLETED') {
        const st = new Date(start.getTime() + 5 * 60000), fi = new Date(start.getTime() + 55 * 60000);
        await prisma.visit.create({ data: { appointmentId: a.id, startedAt: st, startedByName: emp.name, finishedAt: fi, report: 'Serviço realizado conforme solicitado. Cliente orientado.', result: 'SUCCESS', needsReturn: i % 6 === 0 } });
        await prisma.visitHistory.createMany({ data: [
          { appointmentId: a.id, userId: emp.userId, userName: emp.name, action: 'Visita iniciada', fromStatus: 'SCHEDULED', toStatus: 'IN_PROGRESS', createdAt: st },
          { appointmentId: a.id, userId: emp.userId, userName: emp.name, action: 'Visita finalizada', fromStatus: 'IN_PROGRESS', toStatus: 'COMPLETED', createdAt: fi },
        ] });
      } else if (status === 'NOT_DONE') {
        await prisma.visit.create({ data: { appointmentId: a.id, notDoneReason: 'Cliente ausente no local.' } });
        await prisma.visitHistory.create({ data: { appointmentId: a.id, userId: emp.userId, userName: emp.name, action: 'Visita não realizada', fromStatus: 'SCHEDULED', toStatus: 'NOT_DONE', details: { motivo: 'Cliente ausente no local.' }, createdAt: end } });
      } else if (status === 'CANCELED') {
        await prisma.visitHistory.create({ data: { appointmentId: a.id, userId: admin.id, userName: admin.name, action: 'Visita cancelada', fromStatus: 'SCHEDULED', toStatus: 'CANCELED', details: { motivo: 'Solicitado pelo cliente.' }, createdAt: start } });
      } else if (status === 'CONFIRMED') {
        await prisma.visit.create({ data: { appointmentId: a.id, confirmedAt: new Date() } });
      }
      // Lembretes de visitas passadas já considerados enviados
      if (day < 0) await prisma.reminderLog.createMany({ data: [{ appointmentId: a.id, kind: 'LATE' }, { appointmentId: a.id, kind: 'REMINDER_30' }], skipDuplicates: true });
    }
    i++;
  }
  console.log('Seed concluído. Login: admin@empresa.com / Admin@123');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
