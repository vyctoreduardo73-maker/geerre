import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, verifySession } from '@/lib/session';

const PUBLIC = ['/login', '/cadastro', '/offline', '/esqueci-senha', '/redefinir-senha', '/api/auth/forgot', '/api/auth/reset', '/api/auth/login', '/api/auth/register', '/api/auth/logout', '/api/cron'];
const STAFF_ONLY = [/^\/dashboard/, /^\/clientes$/, /^\/clientes\/novo/, /^\/clientes\/[^/]+\/editar/, /^\/visitas\/nova/, /^\/visitas\/[^/]+\/editar/, /^\/funcionarios/, /^\/relatorios/];
const ADMIN_ONLY = [/^\/usuarios/, /^\/configuracoes/, /^\/auditoria/];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  const isApi = pathname.startsWith('/api/');
  if (!session) {
    if (isApi) return NextResponse.json({ error: 'Sessão expirada. Faça login novamente.' }, { status: 401 });
    const url = new URL('/login', req.url);
    if (pathname !== '/') url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  if (isApi) return NextResponse.next(); // permissões detalhadas são verificadas em cada rota
  const home = session.role === 'EMPLOYEE' ? '/minha-agenda' : '/dashboard';
  if (pathname === '/') return NextResponse.redirect(new URL(home, req.url));
  if (session.role === 'EMPLOYEE' && STAFF_ONLY.some((r) => r.test(pathname))) return NextResponse.redirect(new URL(home, req.url));
  if (session.role !== 'ADMIN' && ADMIN_ONLY.some((r) => r.test(pathname))) return NextResponse.redirect(new URL(home, req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|favicon.png|logo.png|icons/|manifest.webmanifest|sw.js|robots.txt).*)'],
};
