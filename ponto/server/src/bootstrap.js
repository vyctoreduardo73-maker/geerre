// Criação do administrador geral no primeiro acesso, a partir de SUPERADMIN_EMAIL/SUPERADMIN_PASSWORD
// (para plataformas sem terminal: Render, Cloudflare Workers etc.).
import { one } from './db.js';

let done = false;
export async function ensureSuperadmin() {
  if (done || !process.env.SUPERADMIN_EMAIL || !process.env.SUPERADMIN_PASSWORD) return;
  if (!(await one("SELECT 1 FROM users WHERE role='superadmin' LIMIT 1"))) {
    const { seed } = await import('./seed.js');
    try { await seed({}); } catch (e) { if (e.code !== '23505') throw e; } // corrida entre requisições simultâneas
  }
  done = true;
}
