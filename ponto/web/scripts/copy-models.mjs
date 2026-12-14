// Copia os modelos de reconhecimento facial para servir localmente (sem CDN externo)
import fs from 'node:fs';
import path from 'node:path';
const src = path.resolve('node_modules/@vladmandic/face-api/model');
const dst = path.resolve('public/models');
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (/^(tiny_face_detector|face_landmark_68_model|face_recognition|face_expression)/.test(f)) fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
console.log('[models] copiados para public/models');
