// API na Netlify (Functions v2, saída ESM).
// O app Express roda num servidor HTTP interno (loopback) e cada requisição é repassada a ele.
import '../../src/platform-netlify.js';
import http from 'node:http';
import { createApp } from '../../src/app.js';

const PREFIX = '/.netlify/functions/api';
let base;

function start() {
  base ||= new Promise((resolve, reject) => {
    const server = http.createServer(createApp());
    server.keepAliveTimeout = 0;
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  }).catch((e) => { base = null; throw e; });
  return base;
}

export default async (req) => {
  const origin = await start();
  const url = new URL(req.url);
  let path = url.pathname;
  if (path.startsWith(PREFIX)) path = `/api${path.slice(PREFIX.length)}`;

  const headers = new Headers(req.headers);
  headers.set('x-forwarded-host', url.host);
  if (!headers.has('x-forwarded-proto')) headers.set('x-forwarded-proto', url.protocol.replace(':', ''));
  headers.delete('host');
  headers.delete('connection');
  headers.delete('content-length');
  headers.delete('accept-encoding');

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const res = await fetch(origin + path + url.search, {
    method: req.method,
    headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
    redirect: 'manual',
  });

  const out = new Headers();
  res.headers.forEach((v, k) => {
    if (!['set-cookie', 'content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive'].includes(k)) out.set(k, v);
  });
  for (const c of res.headers.getSetCookie()) out.append('set-cookie', c);
  return new Response(res.status === 204 || res.status === 304 ? null : res.body, { status: res.status, headers: out });
};

export const config = { path: ['/api/*', '/.netlify/functions/api/*'] };
