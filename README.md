# 3D System

3D System — gestão completa para impressão 3D: pedidos, orçamentos, estoque de filamentos, financeiro, vitrine, consignados, calculadora 3D e Studio 3D com conversor 3MF/STL/OBJ, corte, pintura e geradores de objetos em STL.

Plataforma pessoal em português para makers de impressão 3D, com Central de funções em 7 grupos: Pedidos, Gestão, Ensino, Ferramentas, Gerador de Objetos, Ferramentas 3D e Configuração.

## O que tem

- **Dashboard:** pedidos ativos, receita do mês, estoque baixo, atrasados, gráfico e pedidos recentes.
- **Pedidos:** Em Andamento, Finalizados, Estatísticas, Calendário e Novo Pedido.
- **Gestão:** Estoque, Financeiro, Orçamento, Vitrine a partir do estoque e Consignados com comissão e lojas parceiras.
- **Ensino:** Aulas e Manuais.
- **Ferramentas:** Calculadora 3D, Escala, Mix Filamento, Mix de Cores, Prompts IA, Links Úteis, Conversor 3MF, Checklist 3D, Otimizador, Cores sem Limites, Checklist de Peças e Separador de Blocos.
- **Gerador de Objetos:** Jarros, Coleira PET, Chaveiros, Letreiros (planejador, sem STL), Gerador de Caixas, QR Code, Logo 3D e Troféus e Medalhas — com download real de STL em 7 dos 8 geradores.
- **Ferramentas 3D / Studio 3D:** visualizador Three.js, conversão STL/OBJ/3MF, corte por plano X/Y/Z com tampas, pintura por face e exportação OBJ/PLY/3MF.
- **Clientes:** cadastro com link direto para o WhatsApp.
- **Configurações:** nome da oficina e WhatsApp, usados no orçamento e na vitrine.

## Rodar localmente

```bash
cp .env.example .env
# edite o .env com uma senha forte
docker compose up -d --build
# abra http://localhost
```

Sem Docker:

```bash
npm install
DATABASE_URL=postgres://usuario:senha@localhost:5432/3dsystem npm start
```

## Login com Google (multi-tenant)

O acesso é por conta Google (Gmail). **1 conta Google = 1 oficina (tenant)**: pedidos, orçamentos, estoque, financeiro, clientes, consignados, aulas, arquivos e configurações de uma oficina são invisíveis para as outras. Não há cadastro por senha.

### 1. Criar as credenciais no Google Cloud Console

1. Abra [Google Cloud Console](https://console.cloud.google.com/) e crie um projeto (ex.: `3D System`).
2. Em **APIs e serviços > Tela de consentimento OAuth**: escolha **Externo**, preencha nome do app e e-mail de suporte. Em **Público-alvo / Test users**, adicione os e-mails que poderão entrar (enquanto o app estiver em modo de teste, só esses e-mails conseguem logar).
3. Em **APIs e serviços > Credenciais > Criar credencial > ID do cliente OAuth**: tipo de aplicativo **Aplicativo da Web**, nome `3D System`.
4. Em **URIs de redirecionamento autorizados**, adicione exatamente:
   ```
   https://3dsystem.app/auth/google/callback
   ```
   (Para testar local, crie outra credencial ou adicione também `http://localhost:3000/auth/google/callback`.)
5. Copie o **ID do cliente** e o **Segredo do cliente**.

### 2. Configurar o `.env` na VPS

```bash
GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=xxxx
GOOGLE_REDIRECT_URI=https://3dsystem.app/auth/google/callback
SESSION_SECRET=$(openssl rand -hex 32)
```

### 3. Rodar a migration no banco existente

```bash
# na VPS, dentro de /opt/3dsystem:
docker compose exec db psql -U 3dsystem -d 3dsystem -f /caminho/para/db/migrate-auth.sql
# (ou, com o DATABASE_URL: psql "$DATABASE_URL" -f db/migrate-auth.sql)
docker compose up -d --build
```

A migration é idempotente (pode rodar mais de uma vez). Ela cria `tenants`, `users` e `sessions`, adiciona `tenant_id` a todas as tabelas de dados e torna a chave de `app_settings` única **por tenant**.

### Como funciona o tenant

- O primeiro login de um Google novo cria um tenant com o nome da oficina = nome do usuário Google (editável depois em **Configurações**, que salva em `workshop_name` e sincroniza o nome do tenant) e o usuário vira `owner` desse tenant.
- **Dados antigos sem tenant são adotados pelo primeiro tenant que fizer login** (`UPDATE ... WHERE tenant_id IS NULL`). Depois disso não sobra registro sem tenant, então os próximos logins começam com a oficina vazia.
- A sessão dura 30 dias (cookie `session`, HttpOnly, SameSite=Lax, Secure em HTTPS). Só o hash SHA-256 do token fica no banco.
- Todas as rotas `/api/*` exigem sessão válida (401 sem ela), exceto `/api/health` (pública) e `/api/auth/me` (que é quem diz se há sessão). O front redireciona para `/login.html` quando recebe 401.
- Sem as credenciais Google no `.env`, `/auth/google` responde 503. Sem a migration rodada, as rotas protegidas respondem 503 pedindo para rodar `db/migrate-auth.sql` — o servidor continua subindo normalmente.

## Deploy na VPS Linux (HostGator)

1. Aponte o DNS do seu domínio para o IP da VPS.
2. Na VPS, instale Docker e Docker Compose, clone o repo em `/opt/3dsystem` e crie o `.env`.
3. Rode `./deploy.sh`.
4. Emita o certificado SSL:
```bash
docker compose run --rm certbot certonly --webroot -w /var/www/certbot -d SEU-DOMINIO --email SEU-EMAIL --agree-tos --non-interactive
```
5. Descomente o bloco 443 em `nginx.conf` e rode `docker compose restart nginx`.

Deploy automático: a cada push na `main`, o GitHub Actions roda `.github/workflows/deploy.yml` por SSH. Configure os 5 Secrets no repo (Settings > Secrets and variables > Actions): `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_PORT`, `DOMAIN`.

## Teste na VPS (2 minutos)

1. Abra o site e crie um pedido e um cliente — devem persistir depois de recarregar.
2. `curl http://localhost/api/health` deve responder `{"status":"ok"}`.
3. Gerador de Jarros → “Gerar e baixar o STL do jarro” → deve baixar `jarro-parametrico.stl`.
4. QR Code → “Gerar placa 3D (STL)” → deve baixar `qr-code-3d.stl`.
5. Confira que cada STL tem mais de 84 bytes e abre no fatiador.

## Backup

```bash
./backup.sh
```

## Licença

MIT — veja `LICENSE`.
