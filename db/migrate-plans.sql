-- 3D System — migration: planos (free/paid) no tenant
-- Idempotente: pode rodar mais de uma vez sem erro.
-- Para bancos que já rodaram db/migrate-auth.sql antes da coluna plan existir:
--   psql "$DATABASE_URL" -f db/migrate-plans.sql
-- ou, dentro do container do banco:
--   docker compose exec db psql -U 3dsystem -d 3dsystem -f db/migrate-plans.sql
-- Depois: docker compose up -d --build
--
-- Planos: free = R$ 0 para sempre; paid = R$ 19,90/mês, semestral R$ 107,90
-- (10% OFF), anual R$ 199,00 (17% OFF). O checkout/pagamento do Plano Pago
-- ainda não existe — o gate no front é suave (aviso, sem bloquear o uso).

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
