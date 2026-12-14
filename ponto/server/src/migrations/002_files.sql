-- Armazenamento de arquivos no banco (STORAGE_DRIVER=db), para servidores sem disco persistente.
-- O conteúdo já chega criptografado (AES-256-GCM) pela aplicação.
CREATE TABLE IF NOT EXISTS stored_files (
  path       text PRIMARY KEY,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
