#!/usr/bin/env bash
# Backup completo do banco PostgreSQL (formato custom, comprimido).
# Uso: DATABASE_URL=postgresql://... ./scripts/backup.sh [pasta_destino]
# Agende no cron do servidor, por exemplo diariamente às 2h:
#   0 2 * * * cd /caminho/sistema-visitas && ./scripts/backup.sh /var/backups/visitas
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${DATABASE_URL:-}" ] && [ -f .env ]; then
  DATABASE_URL=$(grep -E '^DATABASE_URL=' .env | cut -d= -f2- | tr -d '"')
fi
: "${DATABASE_URL:?Defina DATABASE_URL}"
DEST="${1:-backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"
mkdir -p "$DEST"
FILE="$DEST/visitas-$(date +%Y%m%d-%H%M%S).dump"
# Remove o parâmetro ?schema=... que o pg_dump não entende
URL="${DATABASE_URL%%\?*}"
pg_dump --format=custom --no-owner --file="$FILE" "$URL"
echo "Backup gerado: $FILE ($(du -h "$FILE" | cut -f1))"
# Mantém apenas os últimos N dias
find "$DEST" -name 'visitas-*.dump' -mtime +"$KEEP_DAYS" -delete
