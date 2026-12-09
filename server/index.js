// 3D System — API Node 20 + Postgres
// Sem dependências pesadas além de `pg`. Sem frameworks.
// Roda com: node server/index.js  (DATABASE_URL no .env)
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

let Pool = null;
try { ({ Pool } = require('pg')); } catch (e) { Pool = null; }

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_URL = process.env.DATABASE_URL || '';
// --- Login com Google (Gmail) + multi-tenant ---
// Sem dependências novas: só https/crypto nativos.
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'https://3dsystem.app/auth/google/callback';
let SESSION_SECRET = process.env.SESSION_SECRET || '';
if (!SESSION_SECRET) {
  SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[auth] SESSION_SECRET não configurado — gerado um aleatório em memória; sessões não sobrevivem a restart. Gere um fixo com: openssl rand -hex 32');
}
const SESSION_DAYS = 30;
// ---------- Administração (só o dono) ----------
// A área de administração (assinantes + qualificador de leads) é visível
// SOMENTE para o e-mail abaixo. Nenhum outro usuário vê o menu nem consegue
// acessar as rotas /api/admin/* — o servidor responde 403 para qualquer outro
// e-mail, mesmo com sessão válida. A comparação ignora maiúsculas/minúsculas.
const ADMIN_EMAIL = 'usemultihub@gmail.com';
function isAdminEmail(email) { return String(email || '').toLowerCase() === ADMIN_EMAIL; }
// Tabelas de dados que carregam tenant_id (usadas na adoção de dados antigos)
const DATA_TABLES = ['clients', 'orders', 'quotes', 'inventory', 'transactions', 'consignments', 'partners', 'lessons', 'links', 'prompts', 'projects', 'model_files', 'app_settings'];
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

const pool = (Pool && DATABASE_URL) ? new Pool({ connectionString: DATABASE_URL, max: 10 }) : null;
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Whitelist: tabela -> colunas permitidas (INSERT/UPDATE) e colunas de leitura
const TABLES = {
  clients:      { cols: ['name','phone','email','notes'], read: ['id','name','phone','email','notes','created_at'] },
  orders:       { cols: ['client_id','client_name','title','status','priority','due_date','price','notes'], read: ['id','client_id','client_name','title','status','priority','due_date','price','notes','created_at'] },
  quotes:       { cols: ['client_id','client_name','title','items','total','status','valid_until'], read: ['id','client_id','client_name','title','items','total','status','valid_until','created_at'] },
  inventory:    { cols: ['name','kind','color','brand','quantity','unit','min_quantity','price'], read: ['id','name','kind','color','brand','quantity','unit','min_quantity','price','created_at'] },
  transactions: { cols: ['kind','category','description','amount','due_date','status'], read: ['id','kind','category','description','amount','due_date','status','created_at'] },
  consignments: { cols: ['partner_id','partner_name','product','quantity','gross_price','commission_pct','status'], read: ['id','partner_id','partner_name','product','quantity','gross_price','commission_pct','status','created_at'] },
  partners:     { cols: ['name','store','phone','commission_pct','notes'], read: ['id','name','store','phone','commission_pct','notes','created_at'] },
  lessons:      { cols: ['title','category','url','duration_min','notes'], read: ['id','title','category','url','duration_min','notes','created_at'] },
  links:        { cols: ['title','url','category'], read: ['id','title','url','category','created_at'] },
  prompts:      { cols: ['title','category','prompt'], read: ['id','title','category','prompt','created_at'] },
  projects:     { cols: ['name','status','printer','notes'], read: ['id','name','status','printer','notes','created_at'] },
  model_files:  { cols: ['name','original_name','mime','size_bytes','kind'], read: ['id','name','original_name','mime','size_bytes','kind','created_at'] },
  app_settings: { cols: ['key','value'], read: ['id','key','value','created_at'] },
};
const FINANCE_ALIAS = { finance: 'transactions' };
// ---------- Planos (sem checkout/pagamento ainda) ----------
// Funções pagas (exigem Plano Pago no servidor, não só o cadeado do front):
// Vitrine e Consignados (consignments, partners), Ensino (lessons),
// Ferramentas avançadas (prompts, links, projects) e arquivos 3D / Geradores
// (model_files, /api/files). Funções gratuitas: Pedidos (orders), Clientes
// (clients), Estoque (inventory), Financeiro (transactions), Orçamento (quotes),
// Calculadora (não usa API) e Configurações (app_settings, /api/settings).
// O admin (ADMIN_EMAIL) já é tratado como 'paid' em getSession() e nunca é bloqueado.
const PAID_TABLES = new Set(['consignments', 'partners', 'lessons', 'links', 'prompts', 'projects', 'model_files']);
function paidRoute(pathname) {
  if (pathname === '/api/files' || pathname.startsWith('/api/files/')) return true;
  const m = pathname.match(/^\/api\/([a-z_]+)(?:\/\d+)?$/);
  if (!m) return false;
  const t = tableOf(m[1]);
  return !!(t && PAID_TABLES.has(t));
}
// free: R$ 0 para sempre. paid: R$ 19,90/mês, semestral R$ 107,90 (10% OFF), anual R$ 199,00 (17% OFF).
// O pagamento do Plano Pago ainda não existe — o gate no front é suave (aviso, sem bloquear o uso).
const PLANS = {
  free: {
    id: 'free', name: 'Grátis para sempre', price_monthly: 0, currency: 'BRL',
    features: ['Pedidos em andamento', 'Pedidos finalizados', 'Estoque', 'Financeiro', 'Pagamento no PIX ou em até 21x no cartão de crédito'],
  },
  paid: {
    id: 'paid', name: 'Plano Pago', price_monthly: 19.90, currency: 'BRL',
    billing: { monthly: 19.90, semiannual: 107.90, annual: 199.00 },
    discount: { semiannual: '10% OFF', annual: '17% OFF' },
    features: ['Tudo do plano grátis', 'Todas as funções disponibilizadas', 'Taxas de cartão menores', 'Planos com antecipação e sem antecipação'],
  },
};


function tableOf(name) {
  if (TABLES[name]) return name;
  if (FINANCE_ALIAS[name]) return FINANCE_ALIAS[name];
  return null;
}
function isInt(v) { return /^\d+$/.test(String(v)); }
// ---------- Segurança ----------
// Cabeçalhos de segurança: ficam SÓ no nginx (a borda), para não chegarem
// duplicados ao navegador. O Node não os define mais — todo o tráfego de
// produção passa pelo nginx; acesso direto ao Node (localhost) não os tem.
// Não há CSP restritiva: o app.html usa scripts inline, então uma CSP
// estrita quebraria o dashboard.
function send(res, code, obj, type) {
  const body = type === 'text' ? String(obj) : JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': type === 'text' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8' });
  res.end(body);
}
// Erro interno genérico: o detalhe vai só para o log do servidor; o cliente
// recebe sempre a mesma mensagem, sem vazar host, tabelas ou mensagens do driver.
function serverError(res, e) {
  try { console.error('[erro]', e && e.stack ? e.stack : e); } catch (_) {}
  return send(res, 500, { error: 'Erro interno — tente novamente' });
}
// ---------- Rate limiting (em memória, por IP) ----------
// Sem dependências novas. Cada chave guarda os instantes (ms) das requisições
// dentro da janela; entradas antigas são descartadas a cada checagem.
const RATE_LIMITS = new Map();
function rateLimited(req, res, key, limit, windowMs) {
  const now = Date.now();
  const arr = (RATE_LIMITS.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    RATE_LIMITS.set(key, arr);
    const retryAfter = Math.ceil((arr[0] + windowMs - now) / 1000);
    res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': String(Math.max(retryAfter, 1)) });
    res.end(JSON.stringify({ error: 'Muitas requisições — aguarde um momento e tente novamente' }));
    return true;
  }
  arr.push(now);
  RATE_LIMITS.set(key, arr);
  return false;
}
function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || (req.socket && req.socket.remoteAddress) || 'desconhecido';
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function query(text, params) {
  if (!pool) throw new Error('DATABASE_URL não configurado');
  return pool.query(text, params);
}
function pick(body, cols) {
  const out = {};
  for (const c of cols) if (body && Object.prototype.hasOwnProperty.call(body, c)) out[c] = body[c];
  return out;
}
function isHttpUrl(u) { return typeof u === 'string' && /^https?:\/\//i.test(u.trim()); }
// B1: referências (client_id/partner_id) precisam pertencer ao tenant da
// sessão — a FK sozinha só checa existência, não o dono. Sem isso, um tenant
// podia criar um pedido apontando para o cliente de outra oficina.
async function refBelongs(table, id, tid) {
  if (id === null || id === undefined || id === '') return true;
  if (!isInt(id)) return false;
  const r = await query(`SELECT 1 FROM ${table} WHERE id=$1 AND tenant_id=$2`, [id, tid]);
  return r.rows.length > 0;
}
async function checkRefs(table, data, tid) {
  if (table === 'orders' || table === 'quotes') {
    if (Object.prototype.hasOwnProperty.call(data, 'client_id') && !(await refBelongs('clients', data.client_id, tid))) return 'Cliente não encontrado ou de outra oficina';
  }
  if (table === 'consignments') {
    if (Object.prototype.hasOwnProperty.call(data, 'partner_id') && !(await refBelongs('partners', data.partner_id, tid))) return 'Parceiro não encontrado ou de outra oficina';
  }
  return null;
}
function requireDb(res) {
  if (!pool) { send(res, 503, { error: 'Banco de dados não configurado (DATABASE_URL)' }); return false; }
  return true;
}
// ---------- Auth (Google OAuth + sessão por tenant) ----------
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) {
      const k = part.slice(0, i).trim();
      const v = part.slice(i + 1).trim();
      try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
    }
  });
  return out;
}
// ---------- CSRF ----------
// Token por sessão, derivado do token da sessão com HMAC(SESSION_SECRET).
// O front busca o token em GET /api/auth/me e o envia no header X-CSRF-Token
// em toda mutação; o servidor o valida no guarda de /api/*.
// /api/auth/logout é isento: é idempotente (só apaga a própria sessão) e
// precisa funcionar mesmo com o token expirado.
function csrfTokenFor(sessionToken) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(String(sessionToken || '')).digest('hex');
}
function csrfValid(req, session) {
  const given = String(req.headers['x-csrf-token'] || '');
  const want = String(session.csrf || '');
  if (!given || given.length !== want.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want)); } catch (e) { return false; }
}
function isSecureReq(req) {
  return req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted || GOOGLE_REDIRECT_URI.startsWith('https://');
}
function cookieHeader(name, value, req, maxAge, path) {
  let c = name + '=' + encodeURIComponent(value) + '; HttpOnly; Path=' + (path || '/') + '; Max-Age=' + maxAge + '; SameSite=Lax';
  if (isSecureReq(req)) c += '; Secure';
  return c;
}
function signState() {
  const rand = crypto.randomBytes(16).toString('hex');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(rand).digest('hex').slice(0, 16);
  return rand + '.' + sig;
}
function verifyState(state) {
  if (!state || typeof state !== 'string') return false;
  const parts = state.split('.');
  if (parts.length !== 2 || parts[1].length !== 16) return false;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(parts[0]).digest('hex').slice(0, 16);
  try { return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(parts[1])); } catch (e) { return false; }
}
function httpsJson(url, opts) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, opts || {}, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let data;
        try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return reject(new Error('Resposta inválida do Google (HTTP ' + res.statusCode + ')')); }
        if (res.statusCode >= 400) return reject(new Error((data && (data.error_description || data.error)) || ('Google retornou HTTP ' + res.statusCode)));
        resolve(data);
      });
    });
    req.on('error', reject);
    if (opts && opts.body) req.write(opts.body);
    req.end();
  });
}
// O esquema de auth existe no banco? (cache de 60s; servidor não quebra se a migration não rodou)
let authCache = { ready: null, at: 0 };
async function authReady() {
  if (!pool) return false;
  const now = Date.now();
  if (authCache.ready !== null && now - authCache.at < 60000) return authCache.ready;
  try {
    const r = await pool.query("SELECT to_regclass('public.tenants') AS t, to_regclass('public.users') AS u, to_regclass('public.sessions') AS s");
    const c = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='tenant_id'");
    const cp = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='tenants' AND column_name='plan'");
    const ready = !!(r.rows[0].t && r.rows[0].u && r.rows[0].s) && c.rows.length > 0 && cp.rows.length > 0;
    authCache = { ready, at: now };
    return ready;
  } catch (e) { authCache = { ready: false, at: now }; return false; }
}
async function getSession(req) {
  const token = parseCookies(req).session;
  if (!token) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const r = await query('SELECT s.user_id, s.tenant_id, u.name, u.email, u.picture, u.phone, t.name AS tenant_name, t.plan AS tenant_plan FROM sessions s JOIN users u ON u.id=s.user_id JOIN tenants t ON t.id=s.tenant_id WHERE s.token_hash=$1 AND s.expires_at > now()', [hash]);
  if (!r.rows.length) return null;
  const row = r.rows[0];
  // O e-mail do dono (admin) sempre tem acesso completo, como Plano Pago, mesmo que o plano gravado seja free.
  // needs_profile_completion: o telefone não vem do login do Google e é obrigatório — sem ele o app abre na tela de finalizar o perfil.
  return { userId: row.user_id, tenantId: row.tenant_id, user: { name: row.name, email: row.email, picture: row.picture }, tenant: { id: row.tenant_id, name: row.tenant_name, plan: isAdminEmail(row.email) ? 'paid' : (row.tenant_plan || 'free') }, needs_profile_completion: !(row.phone && String(row.phone).trim()), csrf: csrfTokenFor(token) };
}
// Exige sessão válida; responde 401/503 e retorna null quando não há. Em sucesso, retorna a sessão.
// Sem cookie de sessão, responde 401 direto (sem precisar do banco).
async function requireAuth(req, res) {
  if (!parseCookies(req).session) { send(res, 401, { error: 'Não autenticado — faça login com o Google' }); return null; }
  if (!pool) { send(res, 503, { error: 'Banco de dados não configurado (DATABASE_URL)' }); return null; }
  if (!(await authReady())) { send(res, 503, { error: 'Auth/multi-tenant não instalado no banco — rode db/migrate-auth.sql' }); return null; }
  const s = await getSession(req);
  if (!s) { send(res, 401, { error: 'Não autenticado — faça login com o Google' }); return null; }
  return s;
}
// Exige sessão de administrador (e-mail do dono); responde 401/403/503 e retorna null quando não há.
async function requireAdmin(req, res) {
  const s = await requireAuth(req, res);
  if (!s) return null;
  if (!isAdminEmail(s.user.email)) { send(res, 403, { error: 'Acesso restrito — área do administrador' }); return null; }
  return s;
}
async function createSession(client, userId, tenantId) {
  const token = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await client.query('INSERT INTO sessions (token_hash, user_id, tenant_id, expires_at) VALUES ($1,$2,$3,$4)', [hash, userId, tenantId, expires]);
  return { token, expires };
}
function slugify(name) {
  const s = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'oficina';
}
// Busca o usuário pelo google_sub; se for o primeiro login, cria tenant + usuário owner
// e adota os dados antigos sem tenant (UPDATE ... WHERE tenant_id IS NULL).
async function findOrCreateGoogleUser(client, profile) {
  const sub = String(profile.sub || '');
  const email = String(profile.email || '').toLowerCase();
  const name = String(profile.name || email.split('@')[0] || 'Minha oficina');
  const picture = profile.picture || null;
  const existing = await client.query('SELECT u.id, u.tenant_id, t.name AS tenant_name FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.google_sub=$1', [sub]);
  if (existing.rows.length) {
    await client.query('UPDATE users SET name=$1, picture=$2, email=$3 WHERE id=$4', [name, picture, email, existing.rows[0].id]);
    return { userId: existing.rows[0].id, tenantId: existing.rows[0].tenant_id, tenantName: existing.rows[0].tenant_name };
  }
  let base = slugify(name);
  let slug = base; let n = 0;
  for (;;) {
    const chk = await client.query('SELECT 1 FROM tenants WHERE slug=$1', [slug]);
    if (!chk.rows.length) break;
    n += 1; slug = base + '-' + n;
  }
  const tr = await client.query('INSERT INTO tenants (name, slug) VALUES ($1,$2) RETURNING id', [name, slug]);
  const tenantId = tr.rows[0].id;
  const u = await client.query("INSERT INTO users (tenant_id, google_sub, email, name, picture, role) VALUES ($1,$2,$3,$4,$5,'owner') RETURNING id", [tenantId, sub, email, name, picture]);
  await client.query('UPDATE tenants SET owner_user_id=$1 WHERE id=$2', [u.rows[0].id, tenantId]);
  // Adoção de dados antigos sem tenant: SÓ o admin (dono) adota. Se qualquer
  // conta nova adotasse os órfãos, um estranho herdaria pedidos, clientes e
  // financeiro do dono. Registros órfãos que sobrarem ficam sem dono até o
  // admin entrar e adotá-los (ou até serem tratados manualmente no banco).
  if (isAdminEmail(email)) {
    for (const tb of DATA_TABLES) {
      await client.query('UPDATE ' + tb + ' SET tenant_id=$1 WHERE tenant_id IS NULL', [tenantId]);
    }
  }
  return { userId: u.rows[0].id, tenantId, tenantName: name };
}

// ---------- Perfil do usuário (foto + telefone) ----------
// O Google devolve nome, e-mail e foto no login, mas NÃO devolve telefone:
// o telefone é cadastrado no próprio sistema (tela "Meu perfil").
// A foto cadastrada (photo_path) tem prioridade sobre a foto do Google.
const PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const PROFILE_PHOTO_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const PROFILE_PHOTO_RE = /^profile-\d+-\d+\.(png|jpg|webp)$/;
function profilePhotoUrl(name) { return name ? '/uploads/' + name : null; }
function deleteProfilePhotoFile(name) {
  if (!name || !PROFILE_PHOTO_RE.test(name)) return;
  const fp = path.join(UPLOAD_DIR, name);
  if (fp.startsWith(UPLOAD_DIR) && fs.existsSync(fp)) { try { fs.unlinkSync(fp); } catch (e) {} }
}
// Valida o data URL da foto: tipo permitido, base64 válido, até 2 MB e
// assinatura do arquivo conferida (não confia só no MIME declarado).
function parseProfilePhoto(dataUrl) {
  if (typeof dataUrl !== 'string') throw new Error('Foto inválida');
  const m = dataUrl.match(/^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Envie a foto como PNG, JPEG ou WebP');
  const mime = m[1];
  const buf = Buffer.from(m[3], 'base64');
  if (!buf.length) throw new Error('Foto vazia');
  if (buf.length > PROFILE_PHOTO_MAX_BYTES) throw new Error('A foto deve ter no máximo 2 MB');
  const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp = buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  const ok = (mime === 'image/png' && isPng) || (mime === 'image/jpeg' && isJpg) || (mime === 'image/webp' && isWebp);
  if (!ok) throw new Error('O arquivo não é uma imagem PNG, JPEG ou WebP válida');
  return { buf, ext: PROFILE_PHOTO_MIME[mime], mime };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.stl': 'model/stl', '.obj': 'text/plain; charset=utf-8', '.3mf': 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml' };
const ALLOWED_EXT = ['.stl', '.obj', '.3mf'];
// Validação de conteúdo dos arquivos 3D (M8): não confia só na extensão.
// STL binário: 84 bytes de header + contagem de triângulos coerente com o
// tamanho (84 + n*50). STL ASCII: começa com "solid" e tem "facet"/"endsolid".
// OBJ: texto (sem byte NUL) com marcadores típicos (v, f, o, g ou #).
// 3MF: arquivo ZIP (magic PK\x03\x04 ou PK\x05\x06).
// Retorna null quando válido, ou a mensagem de erro (400) quando inválido.
function validateModelFile(buf, ext) {
  if (ext === '.stl') {
    if (buf.length >= 84) {
      const n = buf.readUInt32LE(84);
      if (84 + n * 50 === buf.length) return null;
    }
    const text = buf.toString('ascii', 0, Math.min(buf.length, 1024 * 1024));
    if (/^solid/i.test(text) && /facet/i.test(text) && /endsolid/i.test(text)) return null;
    return 'Arquivo STL inválido';
  }
  if (ext === '.obj') {
    const sample = buf.subarray(0, Math.min(buf.length, 8192));
    if (sample.includes(0)) return 'Arquivo OBJ inválido (conteúdo binário)';
    if (/(^|\n)\s*(v\s|f\s|o\s|g\s|#)/.test(sample.toString('utf8'))) return null;
    return 'Arquivo OBJ inválido';
  }
  if (ext === '.3mf') {
    if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05) && (buf[3] === 0x04 || buf[3] === 0x06)) return null;
    return 'Arquivo 3MF inválido (não é um ZIP)';
  }
  return 'Formato não permitido';
}
// MIME do download derivado da extensão — nunca do Content-Type enviado
// pelo cliente no upload (M8).
function mimeForModelExt(ext) {
  if (ext === '.stl') return 'model/stl';
  if (ext === '.obj') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;

  // Rate limiting: /auth/* no máximo 10 req/min por IP; upload de arquivo 3D
  // no máximo 10 uploads/min por IP. Acima disso, 429 com Retry-After.
  const ip = clientIp(req);
  if (p.startsWith('/auth/') && rateLimited(req, res, 'auth:' + ip, 10, 60 * 1000)) return;
  if (p === '/api/files' && method === 'POST' && rateLimited(req, res, 'upload:' + ip, 10, 60 * 1000)) return;

  // --- Saúde ---
  if (p === '/api/health' && method === 'GET') {
    let db = 'sem banco';
    if (pool) { try { await pool.query('SELECT 1'); db = 'ok'; } catch (e) { console.error('[health] falha no banco:', e && e.message ? e.message : e); db = 'erro'; } }
    return send(res, 200, { status: 'ok', app: '3dsystem', db, time: new Date().toISOString() });
  }

  // --- Login com Google (OAuth 2.0) ---
  if (p === '/auth/google' && method === 'GET') {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return send(res, 503, 'Login com Google não configurado — defina GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no .env' , 'text');
    const state = signState();
    const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, redirect_uri: GOOGLE_REDIRECT_URI, response_type: 'code',
      scope: 'openid email profile', access_type: 'online', prompt: 'select_account', state,
    }).toString();
    res.writeHead(302, { Location: authUrl, 'Set-Cookie': cookieHeader('oauth_state', state, req, 600, '/auth/google/callback') });
    return res.end();
  }
  if (p === '/auth/google/callback' && method === 'GET') {
    try {
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const stateCookie = parseCookies(req).oauth_state;
      if (!code) return send(res, 400, 'Login cancelado ou código ausente' , 'text');
      if (!state || !stateCookie || state !== stateCookie || !verifyState(state)) return send(res, 400, 'State inválido — tente entrar novamente' , 'text');
      if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return send(res, 503, 'Login com Google não configurado' , 'text');
      if (!pool) return send(res, 503, 'Banco de dados não configurado (DATABASE_URL)' , 'text');
      if (!(await authReady())) return send(res, 503, 'Auth/multi-tenant não instalado no banco — rode db/migrate-auth.sql' , 'text');
      const tokens = await httpsJson('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, redirect_uri: GOOGLE_REDIRECT_URI, grant_type: 'authorization_code' }).toString(),
      });
      if (!tokens.access_token) return send(res, 500, 'Google não retornou access_token' , 'text');
      const profile = await httpsJson('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + tokens.access_token } });
      if (!profile.sub || !profile.email) return send(res, 500, 'Google não retornou perfil (sub/email)' , 'text');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const who = await findOrCreateGoogleUser(client, profile);
        const sess = await createSession(client, who.userId, who.tenantId);
        await client.query('COMMIT');
        res.writeHead(302, {
          Location: '/app.html',
          'Set-Cookie': [
            cookieHeader('session', sess.token, req, SESSION_DAYS * 24 * 60 * 60, '/'),
            cookieHeader('oauth_state', '', req, 0, '/auth/google/callback'),
          ],
        });
        return res.end();
      } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    } catch (e) { console.error('[auth] falha no login com Google:', e && e.message ? e.message : e); return send(res, 500, 'Falha no login com Google — tente novamente' , 'text'); }
  }
  if (p === '/api/plans' && method === 'GET') {
    return send(res, 200, { plans: [PLANS.free, PLANS.paid] });
  }
  if (p === '/api/auth/me' && method === 'GET') {
    if (!pool) return send(res, 503, { error: 'Banco de dados não configurado (DATABASE_URL)' });
    if (!(await authReady())) return send(res, 503, { error: 'Auth/multi-tenant não instalado no banco — rode db/migrate-auth.sql' });
    const s = await getSession(req);
    if (!s) return send(res, 401, { error: 'Não autenticado' });
    return send(res, 200, { user: s.user, tenant: s.tenant, is_admin: isAdminEmail(s.user.email), needs_profile_completion: s.needs_profile_completion === true, csrf_token: s.csrf });
  }
  if (p === '/api/auth/logout' && method === 'POST') {
    try {
      const token = parseCookies(req).session;
      if (token && pool && (await authReady())) {
        await query('DELETE FROM sessions WHERE token_hash=$1', [crypto.createHash('sha256').update(token).digest('hex')]);
      }
    } catch (e) { /* logout é idempotente: limpar o cookie mesmo assim */ }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': cookieHeader('session', '', req, 0, '/') });
    return res.end(JSON.stringify({ logged_out: true }));
  }

  // --- Guarda: todas as rotas /api/* exigem sessão, exceto /api/health, /api/plans, /api/auth/me e /api/auth/logout ---
  if (p.startsWith('/api/') && p !== '/api/health' && p !== '/api/plans' && p !== '/api/auth/me' && p !== '/api/auth/logout') {
    const s = await requireAuth(req, res);
    if (!s) return;
    req.session = s;
    const isWrite = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    // CSRF: mutações exigem o token da sessão no header X-CSRF-Token.
    // /api/auth/logout não passa por este guarda e é isento (idempotente).
    if (isWrite && !csrfValid(req, s)) {
      return send(res, 403, { error: 'Token de segurança inválido — recarregue a página e tente novamente' });
    }
    // Telefone obrigatório (imposto no servidor, não só no front): bloqueia
    // ESCRITAS até o telefone ser salvo. Exceções: o próprio perfil (é onde
    // o telefone é cadastrado) e /api/auth/* (ex.: logout).
    if (isWrite && s.needs_profile_completion && !p.startsWith('/api/profile') && !p.startsWith('/api/auth/')) {
      return send(res, 403, { error: 'Complete seu perfil: cadastre o telefone/WhatsApp antes de continuar' });
    }
    // Plano Pago (imposto no servidor, não só o cadeado do front): funções
    // pagas exigem plano 'paid'. O admin já vem como 'paid' em getSession().
    if (paidRoute(p) && s.tenant.plan !== 'paid') {
      return send(res, 403, { error: 'Recurso do Plano Pago — assine o Plano Pago para usar esta função' });
    }
  }

  // --- Perfil do usuário (Meu perfil) — exige sessão (req.session já vem do guarda acima) ---
  if (p === '/api/profile' && method === 'GET') {
    if (!requireDb(res)) return;
    try {
      const r = await query('SELECT u.id, u.name, u.email, u.picture, u.phone, u.photo_path, t.id AS tenant_id, t.name AS tenant_name, t.plan AS tenant_plan FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.id=$1', [req.session.userId]);
      if (!r.rows.length) return send(res, 404, { error: 'Usuário não encontrado' });
      const row = r.rows[0];
      return send(res, 200, { id: row.id, name: row.name, email: row.email, picture: row.picture, phone: row.phone || '', photo_path: row.photo_path || null, photo_url: profilePhotoUrl(row.photo_path), is_admin: isAdminEmail(row.email), needs_profile_completion: !(row.phone && String(row.phone).trim()), tenant: { id: row.tenant_id, name: row.tenant_name, plan: isAdminEmail(row.email) ? 'paid' : (row.tenant_plan || 'free') } });
    } catch (e) { return serverError(res, e); }
  }
  if (p === '/api/profile' && (method === 'PUT' || method === 'PATCH')) {
    if (!requireDb(res)) return;
    try {
      const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}');
      const name = typeof body.name === 'string' ? body.name.trim() : null;
      const phone = typeof body.phone === 'string' ? body.phone.replace(/\D/g, '') : null;
      const tenantName = typeof body.tenant_name === 'string' ? body.tenant_name.trim() : (typeof body.workshop_name === 'string' ? body.workshop_name.trim() : null);
      if (name !== null && (name.length < 1 || name.length > 120)) return send(res, 400, { error: 'Nome inválido (1 a 120 caracteres)' });
      // Telefone/WhatsApp é obrigatório: o Google não o fornece e ele não pode ficar vazio nem ser apagado.
      // Válido: 10 ou 11 dígitos (com DDD). Quem ainda não tem telefone gravado precisa enviá-lo nesta requisição.
      const cur = await query('SELECT phone FROM users WHERE id=$1', [req.session.userId]);
      const currentPhone = cur.rows.length && cur.rows[0].phone ? String(cur.rows[0].phone).replace(/\D/g, '') : '';
      if (phone !== null && (phone.length < 10 || phone.length > 11)) return send(res, 400, { error: 'Telefone/WhatsApp obrigatório: informe um número válido com DDD (10 ou 11 dígitos)' });
      if (phone === null && currentPhone.length < 10) return send(res, 400, { error: 'Telefone/WhatsApp obrigatório: informe um número válido com DDD (10 ou 11 dígitos)' });
      if (tenantName !== null && (tenantName.length < 1 || tenantName.length > 120)) return send(res, 400, { error: 'Nome da oficina inválido (1 a 120 caracteres)' });
      if (name !== null) await query('UPDATE users SET name=$1 WHERE id=$2', [name, req.session.userId]);
      if (phone !== null) await query('UPDATE users SET phone=$1 WHERE id=$2', [phone, req.session.userId]);
      if (tenantName !== null) await query('UPDATE tenants SET name=$1 WHERE id=$2', [tenantName, req.session.tenantId]);
      return send(res, 200, { saved: true });
    } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/profile/photo' && method === 'POST') {
    if (!requireDb(res)) return;
    try {
      const body = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString('utf8') || '{}');
      const parsed = parseProfilePhoto(body.photo);
      const stored = 'profile-' + req.session.userId + '-' + Date.now() + '.' + parsed.ext;
      const prev = await query('SELECT photo_path FROM users WHERE id=$1', [req.session.userId]);
      fs.writeFileSync(path.join(UPLOAD_DIR, stored), parsed.buf);
      await query('UPDATE users SET photo_path=$1 WHERE id=$2', [stored, req.session.userId]);
      if (prev.rows.length && prev.rows[0].photo_path) deleteProfilePhotoFile(prev.rows[0].photo_path);
      return send(res, 200, { photo_path: stored, photo_url: profilePhotoUrl(stored) });
    } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/profile/photo' && method === 'DELETE') {
    if (!requireDb(res)) return;
    try {
      const prev = await query('SELECT photo_path FROM users WHERE id=$1', [req.session.userId]);
      await query('UPDATE users SET photo_path=NULL WHERE id=$1', [req.session.userId]);
      if (prev.rows.length && prev.rows[0].photo_path) deleteProfilePhotoFile(prev.rows[0].photo_path);
      return send(res, 200, { removed: true });
    } catch (e) { return serverError(res, e); }
  }

  // --- Administração (só o dono — ADMIN_EMAIL) ---
  // Uma linha por oficina (tenant), com os dados do dono e contagens reais.
  // Nenhuma tabela nova: tudo vem de tenants, users, orders e clients.
  if (p === '/api/admin/subscribers' && method === 'GET') {
    if (!requireDb(res)) return;
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const r = await query(
        'SELECT t.id AS tenant_id, t.name AS workshop, t.plan, t.created_at,' +
        ' u.name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,' +
        ' (SELECT count(*)::int FROM orders o WHERE o.tenant_id=t.id) AS orders_count,' +
        ' (SELECT count(*)::int FROM clients c WHERE c.tenant_id=t.id) AS clients_count,' +
        ' (SELECT max(o2.created_at) FROM orders o2 WHERE o2.tenant_id=t.id) AS last_order_at' +
        ' FROM tenants t LEFT JOIN users u ON u.id=t.owner_user_id ORDER BY t.created_at DESC'
      );
      return send(res, 200, r.rows);
    } catch (e) { return serverError(res, e); }
  }
  // Qualificador de leads: pontuação calculada das tabelas reais (nada inventado).
  // +30 se tem 5+ pedidos | +20 se tem 3+ clientes | +20 se tem pedido nos últimos 7 dias
  // +15 se cadastrou telefone | +15 se é plano pago. Máximo 100.
  // Classificação: 70+ Quente, 40–69 Morno, abaixo de 40 Frio.
  if (p === '/api/admin/leads' && method === 'GET') {
    if (!requireDb(res)) return;
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const r = await query(
        'SELECT t.id AS tenant_id, t.name AS workshop, t.plan, t.created_at,' +
        ' u.name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,' +
        ' (SELECT count(*)::int FROM orders o WHERE o.tenant_id=t.id) AS orders_count,' +
        ' (SELECT count(*)::int FROM clients c WHERE c.tenant_id=t.id) AS clients_count,' +
        ' (SELECT max(o2.created_at) FROM orders o2 WHERE o2.tenant_id=t.id) AS last_order_at' +
        ' FROM tenants t LEFT JOIN users u ON u.id=t.owner_user_id ORDER BY t.created_at DESC'
      );
      const now = Date.now();
      const leads = r.rows.map((row) => {
        let score = 0; const signals = [];
        if (row.orders_count >= 5) { score += 30; signals.push('5+ pedidos (+30)'); }
        if (row.clients_count >= 3) { score += 20; signals.push('3+ clientes (+20)'); }
        if (row.last_order_at && (now - new Date(row.last_order_at).getTime()) <= 7 * 24 * 60 * 60 * 1000) { score += 20; signals.push('Pedido nos últimos 7 dias (+20)'); }
        if (row.owner_phone) { score += 15; signals.push('Telefone cadastrado (+15)'); }
        if (row.plan === 'paid') { score += 15; signals.push('Plano Pago (+15)'); }
        const level = score >= 70 ? 'Quente' : score >= 40 ? 'Morno' : 'Frio';
        return Object.assign({}, row, { score, level, signals });
      });
      leads.sort((a, b) => b.score - a.score);
      return send(res, 200, leads);
    } catch (e) { return serverError(res, e); }
  }

  // Revogação de sessão pelo admin: derruba TODAS as sessões de um usuário
  // (ex.: conta comprometida — a sessão valeria até 30 dias). Apaga só as
  // sessões daquele usuário, nunca as do admin (revogar o próprio admin é
  // proibido). O front ainda não tem botão para isso; é rota de emergência.
  const revokeMatch = p.match(/^\/api\/admin\/sessions\/(\d+)$/);
  if (revokeMatch && method === 'DELETE') {
    if (!requireDb(res)) return;
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const targetId = revokeMatch[1];
      const u = await query('SELECT email FROM users WHERE id=$1', [targetId]);
      if (!u.rows.length) return send(res, 404, { error: 'Usuário não encontrado' });
      if (isAdminEmail(u.rows[0].email)) return send(res, 403, { error: 'Não é possível revogar as sessões do administrador' });
      const r = await query('DELETE FROM sessions WHERE user_id=$1', [targetId]);
      return send(res, 200, { revoked: true, user_id: Number(targetId), sessions_deleted: r.rowCount });
    } catch (e) { return serverError(res, e); }
  }

  // --- Dashboard ---
  if (p === '/api/dashboard' && method === 'GET') {
    if (!requireDb(res)) return;
    const tid = req.session.tenantId;
    try {
      const [o, t, inv, c] = await Promise.all([
        query("SELECT count(*)::int AS n FROM orders WHERE tenant_id=$1 AND status IN ('em_andamento','pendente')", [tid]),
        query("SELECT coalesce(sum(amount),0)::float AS total FROM transactions WHERE tenant_id=$1 AND kind='receita' AND date_trunc('month', created_at)=date_trunc('month', now())", [tid]),
        query("SELECT count(*)::int AS n FROM inventory WHERE tenant_id=$1 AND quantity <= min_quantity", [tid]),
        query("SELECT count(*)::int AS n FROM orders WHERE tenant_id=$1 AND due_date < CURRENT_DATE AND status IN ('em_andamento','pendente')", [tid]),
      ]);
      const recent = await query('SELECT id, title, status, due_date, price FROM orders WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 10', [tid]);
      return send(res, 200, { active_orders: o.rows[0].n, month_revenue: t.rows[0].total, low_stock: inv.rows[0].n, overdue: c.rows[0].n, recent_orders: recent.rows });
    } catch (e) { return serverError(res, e); }
  }

  // --- CRUD genérico com whitelist ---
  const crud = p.match(/^\/api\/([a-z_]+)(?:\/(\d+))?$/);
  if (crud && !p.startsWith('/api/files') && !p.startsWith('/api/settings')) {
    const table = tableOf(crud[1]);
    if (!table) return send(res, 404, { error: 'Recurso não encontrado' });
    if (!requireDb(res)) return;
    const spec = TABLES[table];
    const id = crud[2];
    const tid = req.session.tenantId;
    try {
      if (method === 'GET' && !id) {
        const rawLimit = Number(url.searchParams.get('limit') || 100);
        const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 100;
        const r = await query(`SELECT ${spec.read.join(',')} FROM ${table} WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT $2`, [tid, limit]);
        return send(res, 200, r.rows);
      }
      if (method === 'GET' && id) {
        if (!isInt(id)) return send(res, 400, { error: 'id inválido' });
        const r = await query(`SELECT ${spec.read.join(',')} FROM ${table} WHERE id=$1 AND tenant_id=$2`, [id, tid]);
        if (!r.rows.length) return send(res, 404, { error: 'Não encontrado' });
        return send(res, 200, r.rows[0]);
      }
      if (method === 'POST') {
        const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}');
        const data = pick(body, spec.cols);
        if (!Object.keys(data).length) return send(res, 400, { error: 'Nenhum campo válido' });
        const refErr = await checkRefs(table, data, tid);
        if (refErr) return send(res, 400, { error: refErr });
        if ((table === 'lessons' || table === 'links') && data.url !== undefined && data.url !== null && data.url !== '' && !isHttpUrl(data.url)) return send(res, 400, { error: 'URL inválida — use http:// ou https://' });
        const keys = Object.keys(data);
        const vals = keys.map((k) => data[k]);
        const r = await query(`INSERT INTO ${table} (${keys.join(',')},tenant_id) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')},$${keys.length + 1}) RETURNING ${spec.read.join(',')}`, [...vals, tid]);
        return send(res, 201, r.rows[0]);
      }
      if ((method === 'PUT' || method === 'PATCH') && id) {
        if (!isInt(id)) return send(res, 400, { error: 'id inválido' });
        const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}');
        const data = pick(body, spec.cols);
        if (!Object.keys(data).length) return send(res, 400, { error: 'Nenhum campo válido' });
        const refErr = await checkRefs(table, data, tid);
        if (refErr) return send(res, 400, { error: refErr });
        if ((table === 'lessons' || table === 'links') && data.url !== undefined && data.url !== null && data.url !== '' && !isHttpUrl(data.url)) return send(res, 400, { error: 'URL inválida — use http:// ou https://' });
        const keys = Object.keys(data);
        const vals = keys.map((k) => data[k]);
        const r = await query(`UPDATE ${table} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1} AND tenant_id=$${keys.length + 2} RETURNING ${spec.read.join(',')}`, [...vals, id, tid]);
        if (!r.rows.length) return send(res, 404, { error: 'Não encontrado' });
        return send(res, 200, r.rows[0]);
      }
      if (method === 'DELETE' && id) {
        if (!isInt(id)) return send(res, 400, { error: 'id inválido' });
        const r = await query(`DELETE FROM ${table} WHERE id=$1 AND tenant_id=$2 RETURNING id`, [id, tid]);
        if (!r.rows.length) return send(res, 404, { error: 'Não encontrado' });
        return send(res, 200, { deleted: true, id: Number(id) });
      }
      return send(res, 405, { error: 'Método não permitido' });
    } catch (e) { return serverError(res, e); }
  }

  // --- Configurações (chave/valor) ---
  if (p === '/api/settings') {
    if (!requireDb(res)) return;
    const tid = req.session.tenantId;
    try {
      if (method === 'GET') {
        const r = await query('SELECT key, value FROM app_settings WHERE tenant_id=$1 ORDER BY key', [tid]);
        const obj = {}; r.rows.forEach((row) => { obj[row.key] = row.value; });
        return send(res, 200, obj);
      }
      if (method === 'POST' || method === 'PUT') {
        const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}');
        for (const [k, v] of Object.entries(body)) {
          if (!/^[a-z0-9_]{1,64}$/.test(k)) continue;
          await query("INSERT INTO app_settings (tenant_id, key, value) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, key) DO UPDATE SET value=EXCLUDED.value", [tid, k, String(v)]);
        }
        // Nome da oficina editável em Configurações: mantém o nome do tenant em sincronia.
        // Mesmo limite do perfil: 1 a 120 caracteres.
        if (body.workshop_name !== undefined && body.workshop_name !== null && body.workshop_name !== '') {
          const wsName = String(body.workshop_name).trim();
          if (wsName.length < 1 || wsName.length > 120) return send(res, 400, { error: 'Nome da oficina inválido (1 a 120 caracteres)' });
          await query('UPDATE tenants SET name=$1 WHERE id=$2', [wsName, tid]);
        }
        return send(res, 200, { saved: true });
      }
      return send(res, 405, { error: 'Método não permitido' });
    } catch (e) { return serverError(res, e); }
  }

  // --- Arquivos 3D: upload / lista / download / excluir ---
  if (p === '/api/files' && method === 'GET') {
    if (!requireDb(res)) return;
    try {
      const r = await query('SELECT id, name, original_name, mime, size_bytes, kind, created_at FROM model_files WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 200', [req.session.tenantId]);
      return send(res, 200, r.rows);
    } catch (e) { return serverError(res, e); }
  }
  if (p === '/api/files' && method === 'POST') {
    // Upload simples: corpo binário + cabeçalhos x-filename / x-kind
    let filename;
    try { filename = path.basename(decodeURIComponent(req.headers['x-filename'] || 'modelo.stl')); }
    catch (e) { return send(res, 400, { error: 'Nome de arquivo inválido' }); }
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) return send(res, 400, { error: 'Formato não permitido. Use .stl, .obj ou .3mf' });
    try {
      const buf = await readBody(req, MAX_FILE_BYTES);
      if (!buf.length) return send(res, 400, { error: 'Arquivo vazio' });
      const contentErr = validateModelFile(buf, ext);
      if (contentErr) return send(res, 400, { error: contentErr });
      const stored = Date.now() + '-' + crypto.randomBytes(6).toString('hex') + ext;
      fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
      if (pool) {
        try {
          const r = await query('INSERT INTO model_files (name, original_name, mime, size_bytes, kind, tenant_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, name, original_name, mime, size_bytes, kind, created_at', [stored, filename, mimeForModelExt(ext), buf.length, req.headers['x-kind'] || 'upload', req.session.tenantId]);
          return send(res, 201, r.rows[0]);
        } catch (e) { return serverError(res, e); }
      }
      return send(res, 201, { name: stored, original_name: filename, size_bytes: buf.length });
    } catch (e) { return send(res, 400, { error: e.message }); }
  }
  const fileMatch = p.match(/^\/api\/files\/(\d+)$/);
  if (fileMatch) {
    const fid = fileMatch[1];
    if (!requireDb(res)) return;
    try {
      const r = await query('SELECT * FROM model_files WHERE id=$1 AND tenant_id=$2', [fid, req.session.tenantId]);
      if (!r.rows.length) return send(res, 404, { error: 'Arquivo não encontrado' });
      const row = r.rows[0];
      const filePath = path.join(UPLOAD_DIR, path.basename(row.name));
      if (method === 'GET') {
        if (!fs.existsSync(filePath)) return send(res, 404, { error: 'Arquivo não está no disco' });
        // MIME derivado da extensão (nunca do Content-Type enviado no upload)
        // e nome sanitizado no Content-Disposition (sem \r, \n ou aspas).
        res.writeHead(200, { 'Content-Type': mimeForModelExt(path.extname(row.name).toLowerCase()), 'Content-Disposition': 'attachment; filename="' + String(row.original_name).replace(/[\r\n"]/g, '') + '"' });
        return fs.createReadStream(filePath).pipe(res);
      }
      if (method === 'DELETE') {
        await query('DELETE FROM model_files WHERE id=$1 AND tenant_id=$2', [fid, req.session.tenantId]);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        return send(res, 200, { deleted: true, id: Number(fid) });
      }
      return send(res, 405, { error: 'Método não permitido' });
    } catch (e) { return serverError(res, e); }
  }

  // --- Foto de perfil (leitura PRIVADA — exige sessão e dono) ---
  // Antes as fotos eram públicas e enumeráveis por qualquer anônimo. Agora
  // só o próprio usuário (ou o admin) baixa a foto: anônimo recebe 401 e
  // outro usuário recebe 403. A autenticação vem antes de qualquer 404, e
  // o nome continua validado pelo padrão fixo (sem barras, sem "..").
  const uploadMatch = p.match(/^\/uploads\/([A-Za-z0-9._-]+)$/);
  if (uploadMatch && method === 'GET') {
    const s = await requireAuth(req, res);
    if (!s) return;
    const fname = uploadMatch[1];
    if (!PROFILE_PHOTO_RE.test(fname)) return send(res, 404, { error: 'Arquivo não encontrado' });
    try {
      const r = await query('SELECT photo_path FROM users WHERE id=$1', [s.userId]);
      const own = r.rows.length && r.rows[0].photo_path === fname;
      if (!own && !isAdminEmail(s.user.email)) return send(res, 403, { error: 'Acesso restrito' });
    } catch (e) { return serverError(res, e); }
    const filePath = path.join(UPLOAD_DIR, fname);
    if (!filePath.startsWith(UPLOAD_DIR) || !fs.existsSync(filePath)) return send(res, 404, { error: 'Arquivo não encontrado' });
    const ext = path.extname(fname).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'private, max-age=86400' });
    return fs.createReadStream(filePath).pipe(res);
  }

  // --- Arquivos estáticos (front) ---
  if (method === 'GET') {
    let rawPath;
    try { rawPath = decodeURIComponent(p); } catch (e) { return send(res, 400, { error: 'URL inválida' }); }
    let filePath = path.join(PUBLIC_DIR, rawPath === '/' ? 'index.html' : rawPath);
    if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'Proibido' });
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
    if (!fs.existsSync(filePath)) return send(res, 404, 'Não encontrado' , 'text');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
    return fs.createReadStream(filePath).pipe(res);
  }
  return send(res, 404, { error: 'Não encontrado' });
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { serverError(res, e); } catch (_) {} }); });
// Limites contra conexões lentas/exaustão (slow-loris): o nginx na frente
// também impõe limites, mas o Node não pode ficar sem os seus.
server.timeout = 30000;
server.headersTimeout = 10000;
server.listen(PORT, HOST, () => console.log('3D System ouvindo em http://' + HOST + ':' + PORT));
module.exports = { server };
