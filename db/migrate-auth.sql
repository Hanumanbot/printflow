-- 3D System — migration: login com Google + multi-tenant
-- Idempotente: pode rodar mais de uma vez sem erro.
-- Rode na VPS (com o banco já existente):
--   psql "$DATABASE_URL" -f db/migrate-auth.sql
-- ou, dentro do container do banco:
--   docker compose exec db psql -U 3dsystem -d 3dsystem -f /docker-entrypoint-initdb.d/migrate-auth.sql
-- (copie o arquivo para dentro do container antes, se necessário)
-- Depois: docker compose up -d --build
--
-- Modelo: 1 conta Google = 1 tenant (oficina). O primeiro login de um
-- Google novo cria o tenant e o usuário vira owner dele. Dados antigos
-- sem tenant (tenant_id NULL) são adotados pelo primeiro tenant que
-- fizer login (UPDATE ... WHERE tenant_id IS NULL) — depois disso não
-- sobra nenhum registro sem tenant para os próximos logins adotarem.

-- ---------- tenants / users / sessions ----------
CREATE TABLE IF NOT EXISTS tenants (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE,
  owner_user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  google_sub TEXT UNIQUE,
  email TEXT UNIQUE,
  name TEXT,
  picture TEXT,
  role TEXT NOT NULL DEFAULT 'owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- owner_user_id aponta para users(id); criado depois de users existir.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tenants_owner_user') THEN
    ALTER TABLE tenants ADD CONSTRAINT fk_tenants_owner_user
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  token_hash TEXT UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Plano do tenant (free/paid). Padrão: free.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';

CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub);

-- ---------- tenant_id nas tabelas de dados ----------
ALTER TABLE clients       ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE orders        ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE quotes        ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE inventory     ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE transactions  ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE consignments  ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE partners      ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE lessons       ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE links         ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE prompts       ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE projects      ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE model_files   ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE app_settings  ADD COLUMN IF NOT EXISTS tenant_id INTEGER;

-- FKs para tenants (idempotentes, uma por tabela)
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_clients_tenant') THEN ALTER TABLE clients ADD CONSTRAINT fk_clients_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_orders_tenant') THEN ALTER TABLE orders ADD CONSTRAINT fk_orders_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_quotes_tenant') THEN ALTER TABLE quotes ADD CONSTRAINT fk_quotes_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inventory_tenant') THEN ALTER TABLE inventory ADD CONSTRAINT fk_inventory_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_transactions_tenant') THEN ALTER TABLE transactions ADD CONSTRAINT fk_transactions_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_consignments_tenant') THEN ALTER TABLE consignments ADD CONSTRAINT fk_consignments_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_partners_tenant') THEN ALTER TABLE partners ADD CONSTRAINT fk_partners_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_lessons_tenant') THEN ALTER TABLE lessons ADD CONSTRAINT fk_lessons_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_links_tenant') THEN ALTER TABLE links ADD CONSTRAINT fk_links_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_prompts_tenant') THEN ALTER TABLE prompts ADD CONSTRAINT fk_prompts_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_projects_tenant') THEN ALTER TABLE projects ADD CONSTRAINT fk_projects_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_model_files_tenant') THEN ALTER TABLE model_files ADD CONSTRAINT fk_model_files_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_app_settings_tenant') THEN ALTER TABLE app_settings ADD CONSTRAINT fk_app_settings_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE; END IF; END $$;

-- Índices por tenant (um por tabela de dados)
CREATE INDEX IF NOT EXISTS idx_clients_tenant       ON clients(tenant_id);
CREATE INDEX IF NOT EXISTS idx_orders_tenant        ON orders(tenant_id);
CREATE INDEX IF NOT EXISTS idx_quotes_tenant        ON quotes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_tenant     ON inventory(tenant_id);
CREATE INDEX IF NOT EXISTS idx_transactions_tenant  ON transactions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_consignments_tenant  ON consignments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_partners_tenant      ON partners(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lessons_tenant       ON lessons(tenant_id);
CREATE INDEX IF NOT EXISTS idx_links_tenant         ON links(tenant_id);
CREATE INDEX IF NOT EXISTS idx_prompts_tenant       ON prompts(tenant_id);
CREATE INDEX IF NOT EXISTS idx_projects_tenant      ON projects(tenant_id);
CREATE INDEX IF NOT EXISTS idx_model_files_tenant   ON model_files(tenant_id);
CREATE INDEX IF NOT EXISTS idx_app_settings_tenant  ON app_settings(tenant_id);

-- ---------- app_settings: chave passa a ser única POR tenant ----------
-- Antes: key UNIQUE (um único valor de cada chave no banco inteiro).
-- Depois: UNIQUE (tenant_id, key) — cada oficina tem suas próprias chaves.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_settings_key_key') THEN
    ALTER TABLE app_settings DROP CONSTRAINT app_settings_key_key;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_settings_tenant_key ON app_settings(tenant_id, key);
