export class HttpError extends Error {
  constructor(status, message, code = null, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const bad = (msg, code = 'BAD_REQUEST', extra) => new HttpError(400, msg, code, extra);
export const forbidden = (msg = 'Acesso negado.') => new HttpError(403, msg, 'FORBIDDEN');
export const notFound = (msg = 'Registro não encontrado.') => new HttpError(404, msg, 'NOT_FOUND');

/** Valida corpo/consulta com um schema zod e devolve dados tipados */
export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw bad(`Campo inválido: ${first.path.join('.') || 'corpo'} — ${first.message}`, 'VALIDATION', { issues: r.error.issues });
  }
  return r.data;
}

export const clientIp = (req) => req.ip;
