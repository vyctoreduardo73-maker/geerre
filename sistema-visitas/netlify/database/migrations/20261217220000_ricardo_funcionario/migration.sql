-- Ricardo é suporte técnico (funcionário), não administrador.
UPDATE "User" SET "role" = 'EMPLOYEE', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "id" = 'cmm_admin_ricardo' AND "role" = 'ADMIN';
