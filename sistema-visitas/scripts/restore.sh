#!/usr/bin/env bash
# Restaura um backup gerado por backup.sh (SUBSTITUI os dados atuais!).
# Uso: DATABASE_URL=postgresql://... ./scripts/restore.sh backups/visitas-AAAAMMDD-HHMMSS.dump
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${DATABASE_URL:-}" ] && [ -f .env ]; then
  DATABASE_URL=$(grep -E '^DATABASE_URL=' .env | cut -d= -f2- | tr -d '"')
fi
: "${DATABASE_URL:?Defina DATABASE_URL}"
FILE="${1:?Informe o arquivo .dump}"
read -r -p "Isto substituirá os dados atuais pelo backup $FILE. Continuar? (digite SIM) " ok
[ "$ok" = "SIM" ] || { echo "Cancelado."; exit 1; }
if [ "${FILE##*.}" = "enc" ]; then
  : "${BACKUP_PASSPHRASE:?Arquivo criptografado: defina BACKUP_PASSPHRASE}"
  TMP="$(mktemp)"; trap 'rm -f "$TMP"' EXIT
  openssl enc -d -aes-256-cbc -pbkdf2 -in "$FILE" -out "$TMP" -pass env:BACKUP_PASSPHRASE
  FILE="$TMP"
fi
pg_restore --clean --if-exists --no-owner --dbname="${DATABASE_URL%%\?*}" "$FILE"
echo "Restauração concluída."
