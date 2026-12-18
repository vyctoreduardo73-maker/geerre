// Pode ser chamado por um agendador externo (ex.: cron do servidor) com o CRON_SECRET
import { NextResponse } from 'next/server';
import { runReminders } from '@/lib/reminders';

async function handler(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get('authorization')?.replace('Bearer ', '') ?? new URL(req.url).searchParams.get('secret');
  if (!secret || given !== secret) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  const sent = await runReminders();
  return NextResponse.json({ ok: true, sent });
}
export const GET = handler;
export const POST = handler;
