// Netlify Functions: toda a API (/api/*) roda no app Express via serverless-http.
// O redirecionamento /api/* -> /.netlify/functions/api/:splat está no netlify.toml.
import '../../src/platform-netlify.js';
import serverless from 'serverless-http';
import { createApp } from '../../src/app.js';

const PREFIX = '/.netlify/functions/api';
let run;

export const handler = async (event, context) => {
  // Restaura o caminho original /api/... caso a plataforma entregue o caminho reescrito
  if (event.path?.startsWith(PREFIX)) event.path = `/api${event.path.slice(PREFIX.length)}`;
  run ||= serverless(createApp(), {
    binary: ['application/pdf', 'application/vnd.*', 'application/octet-stream', 'application/zip', 'image/*', 'text/csv'],
  });
  return run(event, context);
};
