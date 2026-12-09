# 3D System

3D System — gestão completa para impressão 3D: pedidos, orçamentos, estoque de filamentos, financeiro, vitrine, consignados, calculadora 3D e Studio 3D com conversor 3MF/STL/OBJ, corte, pintura e geradores de objetos em STL.

Plataforma pessoal em português para makers de impressão 3D, com Central de funções em 7 grupos: Pedidos, Gestão, Ensino, Ferramentas, Gerador de Objetos, Ferramentas 3D e Configuração.

## Estrutura do site

- `/` — página inicial (`public/index.html`): hero, Central de funções (links para o app), Planos e rodapé. Logo em `public/logo.png`.
- `/app.html` — o dashboard/sistema (`public/app.html`): Central de funções, Dashboard, Pedidos, Estoque, Financeiro, Orçamentos, Vitrine, Consignados, Clientes, Ensino, Ferramentas, Geradores e Studio 3D. Exige login.
- `/login.html` — login com Google (`public/login.html`).
- `/logo.png` — logo oficial (cubo em camadas + "3D System / Soluções em Impressão", fundo transparente).
- Favicon (`public/favicon.png`, `favicon-192.png`, `favicon-32.png`, `favicon.ico`): recortado do cubo da logo com PIL (fundo branco) — não é mais o ícone desenhado anterior.

## Tema claro/escuro (dashboard)

O dashboard (`/app.html`) tem botão ☀️/🌙 no topo. O tema é salvo em `localStorage` (`3dsystem-theme`); na primeira visita, respeita o `prefers-color-scheme` do sistema. Padrão: claro. A página inicial continua sempre branca.

## Planos

| Plano | Preço |
|---|---|
| Grátis para sempre | R$ 0 |
| Plano Pago | R$ 19,90/mês · Semestral R$ 107,90 (10% OFF) · Anual R$ 199,00 (17% OFF) |

- **Grátis:** Pedidos em andamento, Pedidos finalizados, Estoque, Financeiro, pagamento no PIX ou em até 21x no cartão de crédito.
- **Plano Pago:** tudo do grátis + todas as funções disponibilizadas, taxas de cartão menores, planos com antecipação e sem antecipação.
- O plano fica em `tenants.plan` (`free` por padrão; `GET /api/plans` retorna os planos e `GET /api/auth/me` inclui o plano do tenant). No dashboard aparece um selo com o plano atual e um botão "Fazer upgrade" — os dois abrem a tela de pagamento.
- **Trava do plano Grátis:** todas as funções aparecem à mostra, mas as do Plano Pago (Geradores, Studio 3D, Ferramentas avançadas, Vitrine, Consignados, Ensino) exibem um pequeno cadeado vermelho no canto do bloco quando o plano é Grátis; Pedidos, Estoque, Financeiro, Orçamento, Calculadora 3D e Configurações continuam livres. Clicar numa função com cadeado (ou num item pago do menu lateral) abre a tela de pagamento em vez da função. No plano Pago não há cadeados e tudo abre normalmente. Se o plano não puder ser lido, o dashboard trata como Grátis (cadeados visíveis) em vez de quebrar.
- **Tela de pagamento (modal em `public/app.html`):** título "Assine o Plano Pago", 3 períodos selecionáveis (Mensal R$ 19,90/mês, Semestral R$ 107,90 com 10% OFF, Anual R$ 199,00 com 17% OFF, com o total de cada opção e o parcelamento em até 21x no cartão), lista de vantagens do Plano Pago e formas de pagamento Pix (QR code / copia e cola no app do banco) e Cartão de crédito em até 21x. Funciona em tema claro e escuro.
- **Checkout/pagamento ainda não conectado:** a tela de pagamento não coleta dados de cartão (não há nenhum campo de número de cartão/CVV) e o botão "Assinar Plano Pago" só exibe o aviso de que o checkout ainda não está conectado e que o próximo passo é ligar um gateway de pagamento. Não há gateway, chave Pix, link de pagamento nem cobrança — a escolha do gateway é o próximo passo.

## Perfil do usuário (Meu perfil)

No menu do dashboard, em **Meu perfil** (também acessível por `public/app.html`, seção `s-perfil`):

- **Foto:** o Google já devolve uma foto no login, mas dá para cadastrar outra — botão **Trocar foto** (PNG, JPEG ou WebP, no máximo 2 MB), com pré-visualização imediata antes de salvar. A foto cadastrada aparece grande no perfil e pequena no avatar da topbar, com prioridade sobre a foto do Google. O botão **Remover foto** apaga a foto cadastrada e volta a usar a foto do Google.
- **Nome:** nome de exibição (editável; o login do Google preenche com o nome da conta na primeira entrada).
- **E-mail:** vem da conta Google, somente leitura — não pode ser alterado por aqui.
- **Telefone / WhatsApp:** o Google **não** devolve telefone no login, por isso o campo é cadastrado aqui, com máscara `(00) 00000-0000`. No banco ficam só os dígitos.
- **Telefone obrigatório na primeira entrada:** quem ainda não tem telefone cadastrado, ao fazer login o app já abre direto na tela **Meu perfil** com o aviso "Finalize seu perfil: o telefone/WhatsApp é obrigatório para continuar" e o campo em destaque (borda vermelha). Enquanto o telefone não for salvo, qualquer tentativa de navegar para outra tela (menu lateral ou funções) volta para o perfil. Depois de salvo um telefone válido, a trava some e a navegação volta ao normal, sem recarregar a página. O telefone tem que ter 10 ou 11 dígitos (com DDD) — o cliente valida antes de enviar e o servidor (`PUT /api/profile`) responde 400 se vier vazio, incompleto ou inválido; também não é possível apagar o telefone depois de cadastrado. `GET /api/auth/me` e `GET /api/profile` devolvem `needs_profile_completion: true` enquanto o telefone estiver vazio.
- **Nome da oficina:** edita o nome do tenant (a oficina da conta) e fica em sincronia com Configurações.
- **Plano atual:** selo com o plano do tenant (Grátis ou Pago).

No servidor: `GET /api/profile` (lê o perfil), `PUT /api/profile` (atualiza nome, telefone e nome da oficina), `POST /api/profile/photo` (envia a foto como base64 `data:image/...`, valida tipo e tamanho e salva em `uploads/` como `profile-<userId>-<timestamp>.ext`), `DELETE /api/profile/photo` (remove a foto cadastrada). Todas exigem sessão e só mexem no usuário/tenant logado. A foto é servida em `GET /uploads/<arquivo>`, só para arquivos de perfil (`profile-*`), sem expor outros arquivos. No banco: `users.phone` e `users.photo_path` — criados por `db/migrate-profile.sql` (idempotente; rode na VPS) e já presentes em `db/init.sql` para bancos novos.

## Administração (só o dono)

A área de administração é visível **somente** para o e-mail do dono, `usemultihub@gmail.com` (constante `ADMIN_EMAIL` em `server/index.js`; a comparação ignora maiúsculas/minúsculas). Nenhum outro usuário vê o item **Assinantes** no menu lateral nem consegue acessar os dados: as chamadas às rotas admin só acontecem quando `GET /api/auth/me` (ou `GET /api/profile`) responde `is_admin: true`, e o servidor responde **403** para qualquer outro e-mail, mesmo com sessão válida. Se um não-admin tentar abrir a seção, vê "Acesso restrito".

A tela (seção `s-admin` em `public/app.html`) tem duas abas:

- **Assinantes** (`GET /api/admin/subscribers`): uma linha por oficina (tenant), com nome da oficina, nome/e-mail/telefone do dono, plano (free/paid), data de criação da conta, contagem de pedidos e de clientes, e data do último pedido. Ordenada por data de criação (mais recentes primeiro). Usa só as tabelas existentes (`tenants`, `users`, `orders`, `clients`) — nenhuma tabela nova.
- **Qualificador de leads** (`GET /api/admin/leads`): as mesmas oficinas com uma pontuação e uma classificação, calculadas dos dados reais do sistema (nada inventado):
  - **+30** se tem 5+ pedidos
  - **+20** se tem 3+ clientes
  - **+20** se tem pedido nos últimos 7 dias
  - **+15** se cadastrou telefone
  - **+15** se é Plano Pago
  - Máximo 100. Classificação: **70+ Quente** (vermelho/laranja), **40–69 Morno** (amarelo), **abaixo de 40 Frio** (cinza). Ordenada por pontuação decrescente. A tabela mostra também os sinais que somaram pontos.
- Não precisa de migration nova: as rotas usam as tabelas que já existem.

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

A migration é idempotente (pode rodar mais de uma vez). Ela cria `tenants`, `users` e `sessions`, adiciona `tenant_id` a todas as tabelas de dados e torna a chave de `app_settings` única **por tenant**. Ela também cria a coluna `tenants.plan` (`free` por padrão). Quem já rodou a migration de auth antes da coluna `plan` existir pode rodar só `db/migrate-plans.sql`, que adiciona apenas essa coluna (também idempotente).

### Como funciona o tenant

- O primeiro login de um Google novo cria um tenant com o nome da oficina = nome do usuário Google (editável depois em **Configurações**, que salva em `workshop_name` e sincroniza o nome do tenant) e o usuário vira `owner` desse tenant.
- **Dados antigos sem tenant são adotados SOMENTE quando o admin (dono, `usemultihub@gmail.com`) faz login** (`UPDATE ... WHERE tenant_id IS NULL`). Qualquer outra conta nova começa com a oficina vazia e não herda nada — antes, qualquer primeiro login adotava os órfãos.
- A sessão dura 30 dias (cookie `session`, HttpOnly, SameSite=Lax, Secure em HTTPS). Só o hash SHA-256 do token fica no banco.
- Todas as rotas `/api/*` exigem sessão válida (401 sem ela), exceto `/api/health` (pública) e `/api/auth/me` (que é quem diz se há sessão). O front redireciona para `/login.html` quando recebe 401.
- Sem as credenciais Google no `.env`, `/auth/google` responde 503. Sem a migration rodada, as rotas protegidas respondem 503 pedindo para rodar `db/migrate-auth.sql` — o servidor continua subindo normalmente.

## Segurança

- **Adoção de dados órfãos só pelo admin:** registros com `tenant_id IS NULL` só são adotados quando o e-mail do dono (`usemultihub@gmail.com`) faz login. Outras contas novas não herdam nada.
- **Plano e telefone impostos no servidor:** o guarda de `/api/*` bloqueia escritas (POST/PUT/PATCH/DELETE) de quem não cadastrou telefone (exceto o próprio `/api/profile` e `/api/auth/*`) e bloqueia as funções pagas para o plano free — não é só o cadeado do front. Funções pagas: Vitrine e Consignados (`consignments`, `partners`), Ensino (`lessons`), Ferramentas avançadas (`prompts`, `links`, `projects`) e arquivos 3D (`model_files`, `/api/files`). Gratuitas: Pedidos, Clientes, Estoque, Financeiro, Orçamento, Dashboard e Configurações. O admin é tratado como Plano Pago e nunca é bloqueado.
- **Cabeçalhos de segurança:** SÓ o nginx (443) envia `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` e `Strict-Transport-Security` — antes nginx e Node definiam os mesmos e a resposta chegava duplicada. Não há CSP restritiva porque o dashboard usa scripts inline (pendência conhecida).
- **Fotos de perfil privadas:** `GET /uploads/:file` exige sessão válida e só serve a foto do próprio usuário (ou do admin). Anônimo recebe 401 e outro usuário recebe 403; antes qualquer pessoa baixava a foto de qualquer usuário.
- **Upload 3D com validação de conteúdo:** `POST /api/files` valida o conteúdo, não só a extensão — STL binário (84 + n×50 bytes) ou ASCII (`solid`/`facet`/`endsolid`), OBJ texto (sem byte NUL, com marcadores `v`/`f`/`o`/`g`/`#`) e 3MF como ZIP (magic `PK`). O `Content-Type` do download é derivado da extensão, nunca do header enviado pelo cliente.
- **Backups fora do Git:** `backups/` está no `.gitignore` — dumps com dados de todas as oficinas não podem mais ser commitados por acidente.
- **Referências entre tenants bloqueadas:** no CRUD genérico, `client_id`/`partner_id` são verificados contra o tenant da sessão antes de INSERT/UPDATE; referência de outra oficina dá 400.
- **URLs de aulas só http/https:** `lessons` e `links` rejeitam no servidor qualquer URL que não comece com `http://` ou `https://` (400), e o front só renderiza o link quando passa no mesmo teste — nada de `javascript:`.
- **CSV sem injeção de fórmula:** `exportCSV()` prefixa com apóstrofo células que começam com `=`, `+`, `-` ou `@` e envolve todas as células em aspas com escape.
- **Robustez:** `decodeURIComponent` (cookies, `x-filename`, arquivos estáticos) está em `try/catch` (400 em valor malformado, não 500) e o parâmetro `limit` é validado com `Number.isFinite` (default 100 quando inválido).
- **Nome da oficina limitado:** `/api/settings` aplica o mesmo limite do perfil (1–120 caracteres, 400 se fora).
- **Download sem quebra de header:** o nome original no `Content-Disposition` é sanitizado (sem `\r`, `\n` ou `"`).
- **Renovação automática do SSL:** `scripts/renew-ssl.sh` (`certbot renew` + reload do nginx). Ativar na VPS com cron semanal — veja "Renovação do SSL" abaixo. O certificado atual expira em 2027-03-08.
- **SESSION_SECRET fixo é obrigatório em produção:** sem ele o servidor gera um aleatório a cada restart e TODOS os usuários são deslogados (as sessões e os tokens CSRF dependem dele). O `.env.example` documenta isso.
- **Sem persistência local silenciosa:** quando a API falha, `apiCreate()`/`apiDelete()` NÃO salvam mais no `localStorage` como se fossem dados reais — mostram um alerta de que nada foi salvo. `apiList()` continua lendo o cache local existente, mas exibe o aviso amarelo "dados salvos neste navegador (não sincronizados)".
- **CSRF:** o servidor gera um token por sessão (HMAC do token da sessão com `SESSION_SECRET`), devolve em `GET /api/auth/me` e exige o header `X-CSRF-Token` em toda mutação de `/api/*` (403 sem ele). O front o envia em todas as mutações. `/api/auth/logout` é isento por ser idempotente (só apaga a própria sessão) e precisar funcionar mesmo com o token expirado.
- **Revogação de sessão pelo admin:** `DELETE /api/admin/sessions/:userId` (só admin) apaga todas as sessões daquele usuário — nunca as do próprio admin. Rota de emergência (sem botão no front ainda).
- **Timeouts no Node:** `server.timeout = 30000` e `server.headersTimeout = 10000` contra conexões lentas/exaustão (slow-loris).
- **SRI nos scripts de CDN:** os três scripts do cdnjs (Three.js r128, JSZip 3.10.1, qrcode-generator 1.4.4) carregam com `integrity` (sha384) + `crossorigin="anonymous"`.
- **Erros genéricos:** falhas 500 respondem sempre `{ error: 'Erro interno — tente novamente' }`; o detalhe vai só para o log do servidor. Códigos 401/403/404 e mensagens de validação 400 não mudaram.
- **Rate limiting:** no máximo 10 req/min por IP em `/auth/*` e 10 uploads/min por IP em `POST /api/files`, no servidor (em memória) e no nginx (`limit_req`); acima disso, 429 com `Retry-After`.
- **Senha do Postgres sem default:** `docker-compose.yml` exige `POSTGRES_PASSWORD` no `.env` (`${POSTGRES_PASSWORD:?defina POSTGRES_PASSWORD no .env}`) e falha sem ele, em vez de subir com uma senha padrão conhecida.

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

## Renovação do SSL

O certificado Let's Encrypt expira em 2027-03-08. Para renovar automaticamente, ative o cron semanal na VPS:

```bash
crontab -e
# adicione esta linha (domingo, 3h):
0 3 * * 0 cd /opt/3dsystem && ./scripts/renew-ssl.sh >> /var/log/3dsystem-renew.log 2>&1
```

O script roda `docker compose run --rm certbot renew` (só renova quando faltam menos de 30 dias) e recarrega o nginx. Para testar manualmente: `./scripts/renew-ssl.sh`.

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
