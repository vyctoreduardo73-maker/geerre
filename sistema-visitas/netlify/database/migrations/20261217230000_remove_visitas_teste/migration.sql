-- Remove as duas últimas visitas criadas (testes), a pedido do administrador.
-- Histórico, anexos, notificações e lembretes dessas visitas são apagados em cascata.
CREATE TEMP TABLE "_visitas_teste" AS
  SELECT "id", "code", "clientId", "employeeId", "startAt" FROM "Appointment"
  WHERE "companyId" = 'cmm_sistemas'
  ORDER BY "createdAt" DESC
  LIMIT 2;

INSERT INTO "AuditLog" ("id", "companyId", "userName", "action", "entity", "entityId", "details")
SELECT 'del_teste_' || "id", 'cmm_sistemas', 'Sistema', 'DELETE', 'Appointment', "id",
       jsonb_build_object('motivo', 'Visita de teste removida a pedido do administrador', 'codigo', "code", 'cliente', "clientId", 'funcionario', "employeeId", 'inicio', "startAt")
FROM "_visitas_teste";

DELETE FROM "Appointment" WHERE "id" IN (SELECT "id" FROM "_visitas_teste");

DROP TABLE "_visitas_teste";
