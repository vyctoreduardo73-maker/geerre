// Backup automático com pg_dump (formato custom, comprimido) + rotação.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

export async function runBackup() {
  await fs.mkdir(config.backupDir, { recursive: true });
  const file = path.join(config.backupDir, `ponto-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
  await new Promise((resolve, reject) => {
    const p = spawn('pg_dump', ['--format=custom', '--no-owner', `--file=${file}`, config.databaseUrl], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`pg_dump falhou (${code}): ${err}`))));
  });
  // rotação
  const cutoff = Date.now() - config.backupRetentionDays * 86_400_000;
  for (const f of await fs.readdir(config.backupDir)) {
    const st = await fs.stat(path.join(config.backupDir, f));
    if (f.endsWith('.dump') && st.mtimeMs < cutoff) await fs.rm(path.join(config.backupDir, f));
  }
  console.log(`[backup] ${file}`);
  return file;
}
