import { runBackup } from './backup.js';
runBackup().then((f) => { console.log('Backup gerado:', f); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
