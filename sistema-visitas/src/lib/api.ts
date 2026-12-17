// Utilidades para as rotas de API: tratamento de erros padronizado
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { ApiError } from './auth';

type Handler<C> = (req: Request, ctx: C) => Promise<Response | unknown>;

export function route<C = { params: Promise<Record<string, string>> }>(fn: Handler<C>) {
  return async (req: Request, ctx: C) => {
    try {
      const out = await fn(req, ctx);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof ApiError) return NextResponse.json({ error: e.message, details: e.extra }, { status: e.status });
      if (e instanceof ZodError) {
        const fields: Record<string, string> = {};
        for (const i of e.issues) fields[i.path.join('.')] = i.message;
        return NextResponse.json({ error: 'Verifique os campos do formulário.', fields }, { status: 400 });
      }
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') return NextResponse.json({ error: 'Já existe um registro com estes dados.' }, { status: 409 });
        if (e.code === 'P2025') return NextResponse.json({ error: 'Registro não encontrado.' }, { status: 404 });
        if (e.code === 'P2003') return NextResponse.json({ error: 'Este registro está vinculado a outros dados e não pode ser removido.' }, { status: 409 });
      }
      console.error('[api]', e);
      return NextResponse.json({ error: 'Erro interno. Tente novamente.' }, { status: 500 });
    }
  };
}

export async function body(req: Request) {
  try { return await req.json(); } catch { throw new ApiError(400, 'Corpo da requisição inválido.'); }
}

export function clientIp(req: Request) {
  return req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || null;
}

// Limite simples de tentativas em memória (por processo)
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowMs }); return; }
  b.n++;
  if (b.n > max) throw new ApiError(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
}
