-- 3D System — migration: perfil do usuário (telefone + foto cadastrada)
-- Idempotente: pode rodar mais de uma vez sem erro.
-- Rode na VPS (com o banco já existente):
--   docker compose exec -T db psql -U 3dsystem -d 3dsystem < db/migrate-profile.sql
-- (ou: psql "$DATABASE_URL" -f db/migrate-profile.sql)
-- Depois: docker compose up -d --build
--
-- O Google devolve nome, e-mail e foto no login, mas NÃO devolve telefone:
-- o telefone é cadastrado no próprio sistema, na tela "Meu perfil".
-- A foto cadastrada (photo_path) tem prioridade sobre a foto do Google;
-- remover a foto cadastrada volta a usar a foto do Google.

-- Telefone/WhatsApp do usuário (só dígitos, no máximo 15). NULL = não informado.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
-- Nome do arquivo da foto cadastrada em uploads/ (ex.: profile-12-1734200000000.png).
-- NULL = sem foto cadastrada (usa a foto do Google, users.picture).
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_path TEXT;
