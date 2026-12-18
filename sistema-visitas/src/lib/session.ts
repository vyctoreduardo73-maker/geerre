// Sessão assinada (JWT) em cookie httpOnly. Compatível com o runtime Edge (middleware).
import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = 'sv_session';
export const SESSION_MAX_AGE = 60 * 60 * 12; // 12 horas

export type SessionPayload = { uid: string; cid: string; role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE'; ver: number; name: string };

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error('AUTH_SECRET ausente ou muito curto (mínimo 32 caracteres).');
  return new TextEncoder().encode(s);
}

export async function signSession(p: SessionPayload) {
  return new SignJWT({ ...p })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(secret());
}

export async function verifySession(token?: string | null): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

export function cookieOptions(maxAge = SESSION_MAX_AGE) {
  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : (process.env.APP_URL ?? '').startsWith('https://');
  return { httpOnly: true, sameSite: 'lax' as const, secure, path: '/', maxAge };
}
