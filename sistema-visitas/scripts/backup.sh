#!/usr/bin/env sh
# Backup completo do banco PostgreSQL (formato custom, comprimido), com cópia opcional para fora do servidor.
# Uso: DATABASE_URL=postgresql://... ./scripts/backup.sh [pasta_destino]
# Agende no cron do servidor, por exemplo diariamente às 2h:
#   0 2 * * * cd /caminho/sistema-visitas && ./scripts/backup.sh /var/backups/visitas
#
# Variáveis opcionais:
#   KEEP_DAYS=30                       dias que os arquivos locais são mantidos
#   BACKUP_PASSPHRASE=...              criptografa o arquivo (AES-256) antes de enviar para fora
#   RCLONE_REMOTE=gdrive:backups       envia com rclone (Google Drive, Dropbox, OneDrive, S3, B2...)
#   BACKUP_S3_URI=s3://bucket/pasta    envia com o AWS CLI (aws s3 cp)
#   REMOTE_KEEP_DAYS=90                dias mantidos no destino do rclone
set -eu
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

# Criptografia opcional (restaure com: openssl enc -d -aes-256-cbc -pbkdf2 -in ARQ.enc -out ARQ.dump)
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -in "$FILE" -out "$FILE.enc" -pass env:BACKUP_PASSPHRASE
  rm -f "$FILE"
  FILE="$FILE.enc"
  echo "Arquivo criptografado: $FILE"
fi

# Cópia fora do servidor: se o servidor for perdido, o backup continua disponível
STATUS=0
if [ -n "${RCLONE_REMOTE:-}" ]; then
  if rclone copy "$FILE" "$RCLONE_REMOTE"; then
    echo "Enviado para $RCLONE_REMOTE"
    rclone delete "$RCLONE_REMOTE" --min-age "${REMOTE_KEEP_DAYS:-90}d" --include 'visitas-*' || true
  else
    echo "ERRO: falha ao enviar para $RCLONE_REMOTE" >&2; STATUS=1
  fi
fi
if [ -n "${BACKUP_S3_URI:-}" ]; then
  if aws s3 cp "$FILE" "${BACKUP_S3_URI%/}/$(basename "$FILE")"; then
    echo "Enviado para $BACKUP_S3_URI"
  else
    echo "ERRO: falha ao enviar para $BACKUP_S3_URI" >&2; STATUS=1
  fi
fi

# Mantém apenas os últimos N dias no servidor
find "$DEST" -name 'visitas-*.dump*' -mtime +"$KEEP_DAYS" -delete
exit $STATUS
