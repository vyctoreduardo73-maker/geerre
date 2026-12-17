-- Nome de exibição da conta suporte@cmmsistemas.com ("Olá, Adrice").
UPDATE "User" SET "name" = 'Adrice', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "id" = 'cmm_admin_suporte' AND "name" = 'Suporte CMM';
UPDATE "Employee" SET "name" = 'Adrice', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "id" = 'cmm_emp_suporte' AND "name" = 'Suporte CMM';
