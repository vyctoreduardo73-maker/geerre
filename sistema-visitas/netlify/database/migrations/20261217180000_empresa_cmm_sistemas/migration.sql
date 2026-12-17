-- Remove os dados de demonstração e cria a empresa CMM SISTEMAS com dois administradores.
-- A senha inicial é provisória: troque em "Alterar senha" no primeiro acesso.
DELETE FROM "Notification";
DELETE FROM "AuditLog";
DELETE FROM "ReminderLog";
DELETE FROM "Attachment";
DELETE FROM "VisitHistory";
DELETE FROM "Visit";
DELETE FROM "Appointment";
DELETE FROM "Client";
DELETE FROM "PasswordResetToken";
DELETE FROM "PushSubscription";
DELETE FROM "Employee";
DELETE FROM "User";
DELETE FROM "Company";
ALTER SEQUENCE "Appointment_code_seq" RESTART WITH 1;

INSERT INTO "Company" ("id", "name", "email", "timezone", "updatedAt")
VALUES ('cmm_sistemas', 'CMM SISTEMAS', 'suporte@cmmsistemas.com', 'America/Sao_Paulo', CURRENT_TIMESTAMP);

INSERT INTO "User" ("id", "companyId", "name", "email", "passwordHash", "role", "updatedAt") VALUES
  ('cmm_admin_vyctor', 'cmm_sistemas', 'Vyctor', 'vyctoreduardo73@gmail.com', '$2b$12$pKFgjc3QocQLgaBDona4Ru2YQyTbqPYl0M/Tc1EPaz7YeDzT61iRW', 'ADMIN', CURRENT_TIMESTAMP),
  ('cmm_admin_suporte', 'cmm_sistemas', 'Suporte CMM', 'suporte@cmmsistemas.com', '$2b$12$pKFgjc3QocQLgaBDona4Ru2YQyTbqPYl0M/Tc1EPaz7YeDzT61iRW', 'ADMIN', CURRENT_TIMESTAMP);

INSERT INTO "Employee" ("id", "companyId", "userId", "name", "position", "updatedAt") VALUES
  ('cmm_emp_vyctor', 'cmm_sistemas', 'cmm_admin_vyctor', 'Vyctor', 'Administrador', CURRENT_TIMESTAMP),
  ('cmm_emp_suporte', 'cmm_sistemas', 'cmm_admin_suporte', 'Suporte CMM', 'Administrador', CURRENT_TIMESTAMP);
