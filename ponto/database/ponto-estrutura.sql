-- =====================================================================
-- Ponto Seguro — estrutura completa do banco de dados (PostgreSQL 14+)
-- Cria o schema "ponto" com todas as tabelas, índices e gatilhos.
-- Como usar: cole no SQL Editor do Supabase (ou rode com psql) em um banco
-- onde o schema "ponto" ainda não exista. Não contém dados.
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS ponto;
-- No Supabase: impede acesso pela API pública
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON SCHEMA ponto FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON SCHEMA ponto FROM authenticated'; END IF;
END $$;
REVOKE ALL ON SCHEMA ponto FROM PUBLIC;
SET search_path TO ponto, public, extensions;

-- =====================================================================
-- Ponto Facial — schema inicial (multiempresa / multi-tenant)
-- Todas as tabelas de negócio carregam company_id para isolamento.
-- =====================================================================

CREATE TABLE companies (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  cnpj            text UNIQUE,
  logo_path       text,
  address         text,
  phone           text,
  email           text,
  timezone        text NOT NULL DEFAULT 'America/Sao_Paulo',
  -- regras de jornada
  late_tolerance_min      int  NOT NULL DEFAULT 10,   -- tolerância diária (CLT art. 58 §1º)
  entry_window_min        int  NOT NULL DEFAULT 120,  -- quanto antes do horário a entrada é aceita
  allow_multiple_shifts   boolean NOT NULL DEFAULT false,
  allow_punch_day_off     boolean NOT NULL DEFAULT false,
  overtime_rules          jsonb NOT NULL DEFAULT '{"weekday_pct":50,"sunday_holiday_pct":100,"max_daily_overtime_min":120}',
  hour_bank_rules         jsonb NOT NULL DEFAULT '{"enabled":true,"expiration_months":6}',
  manager_permissions     jsonb NOT NULL DEFAULT '{"approve_requests":true,"approve_documents":true,"view_reports":true,"view_evidence":false}',
  notification_settings   jsonb NOT NULL DEFAULT '{"late":true,"missing_entry":true,"missing_exit":true,"out_of_area":true,"face_failure":true,"pending_request":true,"journey_exceeded":true,"hour_bank":true}',
  -- segurança
  face_threshold          numeric NOT NULL DEFAULT 0.45,
  max_gps_accuracy_m      int  NOT NULL DEFAULT 150,
  block_suspicious        boolean NOT NULL DEFAULT false,
  require_admin_2fa       boolean NOT NULL DEFAULT true,
  -- LGPD / retenção
  retention_evidence_days int  NOT NULL DEFAULT 180,
  retention_attempts_days int  NOT NULL DEFAULT 365,
  retention_logs_days     int  NOT NULL DEFAULT 1825,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE departments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE branches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  address     text,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE schedules (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name          text NOT NULL,
  type          text NOT NULL CHECK (type IN ('weekly','12x36','flexible','custom')),
  config        jsonb NOT NULL,
  tolerance_min int,             -- sobrescreve tolerância da empresa
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE employees (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name       text NOT NULL,
  cpf             text NOT NULL,
  registration    text NOT NULL,
  email           text,
  phone           text,
  position        text,
  department_id   uuid REFERENCES departments(id) ON DELETE SET NULL,
  branch_id       uuid REFERENCES branches(id) ON DELETE SET NULL,
  admission_date  date,
  schedule_id     uuid REFERENCES schedules(id) ON DELETE SET NULL,
  manager_id      uuid REFERENCES employees(id) ON DELETE SET NULL,
  active          boolean NOT NULL DEFAULT true,
  photo_path      text,
  face_enrolled_at timestamptz,
  hour_bank_initial_min int NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, cpf),
  UNIQUE (company_id, registration)
);
CREATE INDEX ON employees (company_id, active);
CREATE INDEX ON employees (manager_id);

CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid REFERENCES companies(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('superadmin','company_admin','manager','employee','kiosk')),
  name            text NOT NULL,
  email           text NOT NULL,
  password_hash   text NOT NULL,
  employee_id     uuid REFERENCES employees(id) ON DELETE SET NULL,
  kiosk_location_id uuid,
  totp_secret_enc text,
  totp_enabled    boolean NOT NULL DEFAULT false,
  failed_logins   int NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  must_change_password boolean NOT NULL DEFAULT false,
  active          boolean NOT NULL DEFAULT true,
  last_login_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (role = 'superadmin' OR company_id IS NOT NULL)
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));
CREATE INDEX ON users (company_id);

CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,
  stage         text NOT NULL DEFAULT 'full' CHECK (stage IN ('full','mfa','mfa_setup')),
  ip            text,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE access_logs (
  id          bigserial PRIMARY KEY,
  company_id  uuid,
  user_id     uuid,
  email       text,
  event       text NOT NULL,
  success     boolean NOT NULL,
  ip          text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON access_logs (company_id, created_at DESC);

CREATE TABLE locations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  branch_id     uuid REFERENCES branches(id) ON DELETE SET NULL,
  name          text NOT NULL,
  address       text,
  lat           double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng           double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m      int NOT NULL CHECK (radius_m BETWEEN 10 AND 5000),
  applies_to_all boolean NOT NULL DEFAULT false,
  require_qr    boolean NOT NULL DEFAULT false,
  qr_secret     text NOT NULL DEFAULT encode(gen_random_bytes(24),'hex'),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON locations (company_id, active);
ALTER TABLE users ADD CONSTRAINT users_kiosk_loc_fk FOREIGN KEY (kiosk_location_id) REFERENCES locations(id) ON DELETE SET NULL;

CREATE TABLE location_employees (
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  PRIMARY KEY (location_id, employee_id)
);
CREATE TABLE location_departments (
  location_id   uuid NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  PRIMARY KEY (location_id, department_id)
);

CREATE TABLE holidays (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  date        date NOT NULL,
  name        text NOT NULL,
  branch_id   uuid REFERENCES branches(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX holidays_uq ON holidays (company_id, date, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ------------------------------------------------------------- Biometria
CREATE TABLE biometric_consents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  term_version text NOT NULL,
  accepted_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  ip          text,
  user_agent  text,
  revoked_at  timestamptz
);
CREATE INDEX ON biometric_consents (employee_id);

CREATE TABLE face_templates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id   uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  descriptor_enc text NOT NULL,          -- AES-256-GCM (vetor 128-d)
  model         text NOT NULL DEFAULT 'faceapi-resnet34-128d',
  quality       numeric,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON face_templates (company_id, active);

-- Desafios de prova de vida / nonces (uso único)
CREATE TABLE challenges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('enroll','punch')),
  actions     jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

-- ------------------------------------------------------------- Ponto
CREATE TABLE punches (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  employee_id     uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  nsr             bigint NOT NULL,                 -- número sequencial do registro (por empresa)
  protocol        text NOT NULL UNIQUE,
  type            text NOT NULL CHECK (type IN ('entry','break_out','break_in','exit')),
  punched_at      timestamptz NOT NULL,            -- SEMPRE horário do servidor
  work_date       date NOT NULL,
  source          text NOT NULL DEFAULT 'facial' CHECK (source IN ('facial','kiosk','adjustment')),
  location_id     uuid REFERENCES locations(id) ON DELETE SET NULL,
  location_name   text,
  lat             double precision,
  lng             double precision,
  accuracy_m      double precision,
  distance_m      double precision,
  face_distance   double precision,
  liveness_score  double precision,
  qr_verified     boolean NOT NULL DEFAULT false,
  evidence_path   text,
  suspicious      boolean NOT NULL DEFAULT false,
  suspicion_reasons jsonb NOT NULL DEFAULT '[]',
  adjustment_request_id uuid,
  client_request_id text,
  ip              text,
  user_agent      text,
  prev_hash       text,
  hash            text NOT NULL,                   -- cadeia SHA-256 (integridade)
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, nsr),
  UNIQUE (employee_id, client_request_id)
);
CREATE INDEX ON punches (company_id, punched_at DESC);
CREATE INDEX ON punches (employee_id, work_date);

-- Registros originais são imutáveis: correções geram anulações/inclusões
CREATE TABLE punch_annulments (
  punch_id    uuid PRIMARY KEY REFERENCES punches(id) ON DELETE RESTRICT,
  company_id  uuid NOT NULL,
  adjustment_request_id uuid,
  reason      text NOT NULL,
  annulled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE punch_attempts (
  id          bigserial PRIMARY KEY,
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  reason_code text NOT NULL,
  message     text NOT NULL,
  lat         double precision,
  lng         double precision,
  accuracy_m  double precision,
  distance_m  double precision,
  location_id uuid REFERENCES locations(id) ON DELETE SET NULL,
  face_distance double precision,
  suspicious  boolean NOT NULL DEFAULT false,
  details     jsonb NOT NULL DEFAULT '{}',
  ip          text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON punch_attempts (company_id, created_at DESC);

-- ------------------------------------------------------------- Solicitações
CREATE TABLE adjustment_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id   uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date     date NOT NULL,
  category      text NOT NULL CHECK (category IN ('missing_entry','missing_exit','missing_break','gps','camera','face','connection','wrong_punch','other')),
  add_punches   jsonb NOT NULL DEFAULT '[]',     -- [{type, time:"HH:MM"}]
  annul_punch_ids jsonb NOT NULL DEFAULT '[]',
  reason        text NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','info_requested','cancelled')),
  reviewer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note   text,
  reviewed_at   timestamptz,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON adjustment_requests (company_id, status);

CREATE TABLE request_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  uuid NOT NULL REFERENCES adjustment_requests(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  message     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('medical','justification','adjustment','other')),
  title       text NOT NULL,
  description text,
  file_path   text NOT NULL,
  original_name text,
  mime        text,
  size_bytes  int,
  date_from   date,
  date_to     date,
  request_id  uuid REFERENCES adjustment_requests(id) ON DELETE SET NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note text,
  reviewed_at timestamptz,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON documents (company_id, employee_id);

CREATE TABLE timesheet_signatures (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month       text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  data_hash   text NOT NULL,
  signed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  ip          text,
  user_agent  text,
  signed_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, month)
);

-- ------------------------------------------------------------- Notificações
CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid REFERENCES companies(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        text NOT NULL,
  severity    text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','danger','success')),
  title       text NOT NULL,
  message     text NOT NULL,
  link        text,
  dedupe_key  text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, read_at, created_at DESC);
CREATE UNIQUE INDEX notifications_dedupe ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- ------------------------------------------------------------- Auditoria
CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  company_id  uuid,
  user_id     uuid,
  user_name   text,
  action      text NOT NULL,
  entity      text NOT NULL,
  entity_id   text,
  before      jsonb,
  after       jsonb,
  ip          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_logs (company_id, created_at DESC);

-- Imutabilidade: registros de ponto e trilha de auditoria não podem ser
-- alterados nem apagados pela aplicação.
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  IF current_setting('ponto.allow_purge', true) = 'on' AND TG_OP = 'DELETE' THEN
    RETURN OLD;  -- apenas rotina de retenção (LGPD) com flag explícita
  END IF;
  RAISE EXCEPTION 'Tabela % é somente-inclusão (operação % bloqueada)', TG_TABLE_NAME, TG_OP;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER punches_immutable BEFORE UPDATE OR DELETE ON punches
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER annul_immutable BEFORE UPDATE OR DELETE ON punch_annulments
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Contador NSR por empresa
CREATE TABLE nsr_counters (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_nsr   bigint NOT NULL DEFAULT 0,
  last_hash  text
);

-- Armazenamento de arquivos no banco (STORAGE_DRIVER=db), para servidores sem disco persistente.
-- O conteúdo já chega criptografado (AES-256-GCM) pela aplicação.
CREATE TABLE IF NOT EXISTS stored_files (
  path       text PRIMARY KEY,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Fixa o search_path da função de imutabilidade (boa prática de segurança; ela não referencia tabelas)
ALTER FUNCTION forbid_mutation() SET search_path = '';


-- Controle de versões da estrutura (usado pelo sistema para não reaplicar)
CREATE TABLE IF NOT EXISTS ponto.schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now());
INSERT INTO ponto.schema_migrations(name) VALUES ('001_init.sql'), ('002_files.sql'), ('003_function_search_path.sql') ON CONFLICT DO NOTHING;
