-- Cadastro de Ricardo (suporte técnico) na empresa IAG SISTEMAS.
INSERT INTO "User" ("id", "companyId", "name", "email", "passwordHash", "role", "updatedAt")
VALUES ('cmm_admin_ricardo', 'cmm_sistemas', 'Ricardo', 'gameradr913@gmail.com', '$2b$12$IPxJOmMdGQdX0cDdni1TcuStK3EKsX6.uUBXQXybqNna6hzhoEp3.', 'ADMIN', CURRENT_TIMESTAMP)
ON CONFLICT ("email") DO NOTHING;

INSERT INTO "Employee" ("id", "companyId", "userId", "name", "position", "updatedAt")
SELECT 'cmm_emp_ricardo', 'cmm_sistemas', 'cmm_admin_ricardo', 'Ricardo', 'Suporte Técnico', CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "User" WHERE "id" = 'cmm_admin_ricardo')
ON CONFLICT DO NOTHING;
