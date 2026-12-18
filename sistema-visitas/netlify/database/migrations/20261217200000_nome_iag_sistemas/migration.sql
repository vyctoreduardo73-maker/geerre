-- Renomeia a empresa para IAG SISTEMAS (o id interno continua o mesmo).
UPDATE "Company" SET "name" = 'IAG SISTEMAS', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "id" = 'cmm_sistemas' AND "name" = 'CMM SISTEMAS';
