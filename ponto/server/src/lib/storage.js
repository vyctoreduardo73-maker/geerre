// Armazenamento de arquivos sensíveis (evidências faciais, atestados, logotipos).
// Arquivos são criptografados em repouso com AES-256-GCM e servidos apenas por
// rotas autenticadas que verificam escopo de acesso.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { encrypt, decrypt } from './crypto.js';
import { q, one } from '../db.js';

const inDb = () => config.storageDriver === 'db';

const safe = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, '');

export async function saveFile(companyId, folder, buffer, ext = 'bin') {
  const rel = path.join(safe(companyId), safe(folder), `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${safe(ext)}.enc`);
  if (inDb()) {
    await q('INSERT INTO stored_files(path, data) VALUES ($1, $2)', [rel, encrypt(buffer, config.biometricKey)]);
    return rel;
  }
  const abs = path.join(config.dataDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, encrypt(buffer, config.biometricKey), { mode: 0o600 });
  return rel;
}

export async function readFile(rel) {
  if (inDb()) {
    const row = await one('SELECT data FROM stored_files WHERE path=$1', [rel]);
    return row ? decrypt(row.data, config.biometricKey) : null;
  }
  const abs = path.resolve(config.dataDir, rel);
  if (!abs.startsWith(config.dataDir)) throw new Error('Caminho inválido');
  try {
    return decrypt(await fs.readFile(abs), config.biometricKey);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export async function deleteFile(rel) {
  if (!rel) return;
  if (inDb()) { await q('DELETE FROM stored_files WHERE path=$1', [rel]); return; }
  const abs = path.resolve(config.dataDir, rel);
  if (!abs.startsWith(config.dataDir)) return;
  await fs.rm(abs, { force: true });
}

/** Decodifica data URL de imagem JPEG/PNG validando assinatura e tamanho */
export function decodeImageDataUrl(dataUrl, maxBytes = 600_000) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > maxBytes || buf.length < 500) return null;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50;
  const isWebp = buf.subarray(8, 12).toString() === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) return null;
  return { buffer: buf, ext: m[1] === 'jpeg' ? 'jpg' : m[1], mime: `image/${m[1]}` };
}

export function sniffMime(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.subarray(0, 4).toString() === '%PDF') return 'application/pdf';
  if (buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
