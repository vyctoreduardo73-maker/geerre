-- Convite de autocadastro por QR Code: um por empresa.
-- O funcionário lê o QR, informa nome, CPF, e-mail e senha e já entra no sistema.
CREATE TABLE company_invites (
  company_id    uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  token         text NOT NULL UNIQUE,
  active        boolean NOT NULL DEFAULT true,
  schedule_id   uuid REFERENCES schedules(id) ON DELETE SET NULL,   -- escala aplicada automaticamente
  location_ids  uuid[] NOT NULL DEFAULT '{}',                      -- locais liberados automaticamente
  signups       int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
