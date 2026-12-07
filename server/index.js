// PrintFlow — API Node 20 + Postgres
// Sem dependências pesadas além de `pg`. Sem frameworks.
// Roda com: node server/index.js  (DATABASE_URL no .env)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

let Pool = null;
try { ({ Pool } = require('pg')); } catch (e) { Pool = null; }

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_URL = process.env.DATABASE_URL || '';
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

function tableOf(name) {
  if (TABLES[name]) return name;
  if (FINANCE_ALIAS[name]) return FINANCE_ALIAS[name];
  return null;
}
function isInt(v) { return /^\d+$/.test(String(v)); }
function send(res, code, obj, type) {
  const body = type === 'text' ? String(obj) : JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': type === 'text' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8' });
  res.end(body);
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
function requireDb(res) {
  if (!pool) { send(res, 503, { error: 'Banco de dados não configurado (DATABASE_URL)' }); return false; }
  return true;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.stl': 'model/stl', '.obj': 'text/plain; charset=utf-8', '.3mf': 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml' };
const ALLOWED_EXT = ['.stl', '.obj', '.3mf'];

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;

  // --- Saúde ---
  if (p === '/api/health' && method === 'GET') {
    let db = 'sem banco';
    if (pool) { try { await pool.query('SELECT 1'); db = 'ok'; } catch (e) { db = 'erro: ' + e.message; } }
    return send(res, 200, { status: 'ok', app: 'printflow', db, time: new Date().toISOString() });
  }

  // --- Dashboard ---
  if (p === '/api/dashboard' && method === 'GET') {
    if (!requireDb(res)) return;
    try {
      const [o, t, inv, c] = await Promise.all([
        query("SELECT count(*)::int AS n FROM orders WHERE status IN ('em_andamento','pendente')"),
        query("SELECT coalesce(sum(amount),0)::float AS total FROM transactions WHERE kind='receita' AND date_trunc('month', created_at)=date_trunc('month', now())"),
        query("SELECT count(*)::int AS n FROM inventory WHERE quantity <= min_quantity"),
        query("SELECT count(*)::int AS n FROM orders WHERE due_date < CURRENT_DATE AND status IN ('em_andamento','pendente')"),
      ]);
      const recent = await query('SELECT id, title, status, due_date, price FROM orders ORDER BY created_at DESC LIMIT 10');
      return send(res, 200, { active_orders: o.rows[0].n, month_revenue: t.rows[0].total, low_stock: inv.rows[0].n, overdue: c.rows[0].n, recent_orders: recent.rows });
    } catch (e) { return send(res, 500, { error: e.message }); }
  }

  // --- CRUD genérico com whitelist ---
  const crud = p.match(/^\/api\/([a-z_]+)(?:\/(\d+))?$/);
  if (crud && !p.startsWith('/api/files') && !p.startsWith('/api/settings')) {
    const table = tableOf(crud[1]);
    if (!table) return send(res, 404, { error: 'Recurso não encontrado' });
    if (!requireDb(res)) return;
    const spec = TABLES[table];
    const id = crud[2];
    try {
      if (method === 'GET' && !id) {
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));
        const r = await query(`SELECT ${spec.read.join(',')} FROM ${table} ORDER BY created_at DESC LIMIT $1`, [limit]);
        return send(res, 200, r.rows);
      }
      if (method === 'GET' && id) {
        if (!isInt(id)) return send(res, 400, { error: 'id inválido' });
        const r = await query(`SELECT ${spec.read.join(',')} FROM ${table} WHERE id=$1`, [id]);
        if (!r.rows.length) return send(res, 404, { error: 'Não encontrado' });
        return send(res, 200, r.rows[0]);
      }
      if (method === 'POST') {
        const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}');
        const data = pick(body, spec.cols);
        if (!Object.keys(data).length) return send(res, 400, { error: 'Nenhum campo válido' });
        const keys = Object.keys(data);
        const vals = keys.map((k) => data[k]);
        const r = await query(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING ${spec.read.join(',')}`, vals);
        return send(res, 201, r.rows[0]);
      }
      if ((method === 'PUT' || method === 'PATCH') && id) {
        if (!isInt(id)) return send(res, 400, { error: 'id inválido' });
        const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}');
        const data = pick(body, spec.cols);
        if (!Object.keys(data).length) return send(res, 400, { error: 'Nenhum campo válido' });
        const keys = Object.keys(data);
        const vals = keys.map((k) => data[k]);
        const r = await query(`UPDATE ${table} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1} RETURNING ${spec.read.join(',')}`, [...vals, id]);
        if (!r.rows.length) return send(res, 404, { error: 'Não encontrado' });
        return send(res, 200, r.rows[0]);
      }
      if (method === 'DELETE' && id) {
        if (!isInt(id)) return send(res, 400, { error: 'id inválido' });
        const r = await query(`DELETE FROM ${table} WHERE id=$1 RETURNING id`, [id]);
        if (!r.rows.length) return send(res, 404, { error: 'Não encontrado' });
        return send(res, 200, { deleted: true, id: Number(id) });
      }
      return send(res, 405, { error: 'Método não permitido' });
    } catch (e) { return send(res, 500, { error: e.message }); }
  }

  // --- Configurações (chave/valor) ---
  if (p === '/api/settings') {
    if (!requireDb(res)) return;
    try {
      if (method === 'GET') {
        const r = await query('SELECT key, value FROM app_settings ORDER BY key');
        const obj = {}; r.rows.forEach((row) => { obj[row.key] = row.value; });
        return send(res, 200, obj);
      }
      if (method === 'POST' || method === 'PUT') {
        const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}');
        for (const [k, v] of Object.entries(body)) {
          if (!/^[a-z0-9_]{1,64}$/.test(k)) continue;
          await query("INSERT INTO app_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [k, String(v)]);
        }
        return send(res, 200, { saved: true });
      }
      return send(res, 405, { error: 'Método não permitido' });
    } catch (e) { return send(res, 500, { error: e.message }); }
  }

  // --- Arquivos 3D: upload / lista / download / excluir ---
  if (p === '/api/files' && method === 'GET') {
    if (!requireDb(res)) return;
    try {
      const r = await query('SELECT id, name, original_name, mime, size_bytes, kind, created_at FROM model_files ORDER BY created_at DESC LIMIT 200');
      return send(res, 200, r.rows);
    } catch (e) { return send(res, 500, { error: e.message }); }
  }
  if (p === '/api/files' && method === 'POST') {
    // Upload simples: corpo binário + cabeçalhos x-filename / x-kind
    const filename = path.basename(decodeURIComponent(req.headers['x-filename'] || 'modelo.stl'));
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) return send(res, 400, { error: 'Formato não permitido. Use .stl, .obj ou .3mf' });
    try {
      const buf = await readBody(req, MAX_FILE_BYTES);
      if (!buf.length) return send(res, 400, { error: 'Arquivo vazio' });
      const stored = Date.now() + '-' + crypto.randomBytes(6).toString('hex') + ext;
      fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
      if (pool) {
        const r = await query('INSERT INTO model_files (name, original_name, mime, size_bytes, kind) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, original_name, mime, size_bytes, kind, created_at', [stored, filename, req.headers['content-type'] || 'application/octet-stream', buf.length, req.headers['x-kind'] || 'upload']);
        return send(res, 201, r.rows[0]);
      }
      return send(res, 201, { name: stored, original_name: filename, size_bytes: buf.length });
    } catch (e) { return send(res, 400, { error: e.message }); }
  }
  const fileMatch = p.match(/^\/api\/files\/(\d+)$/);
  if (fileMatch) {
    const fid = fileMatch[1];
    if (!requireDb(res)) return;
    try {
      const r = await query('SELECT * FROM model_files WHERE id=$1', [fid]);
      if (!r.rows.length) return send(res, 404, { error: 'Arquivo não encontrado' });
      const row = r.rows[0];
      const filePath = path.join(UPLOAD_DIR, path.basename(row.name));
      if (method === 'GET') {
        if (!fs.existsSync(filePath)) return send(res, 404, { error: 'Arquivo não está no disco' });
        res.writeHead(200, { 'Content-Type': row.mime || 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + row.original_name.replace(/"/g, '') + '"' });
        return fs.createReadStream(filePath).pipe(res);
      }
      if (method === 'DELETE') {
        await query('DELETE FROM model_files WHERE id=$1', [fid]);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        return send(res, 200, { deleted: true, id: Number(fid) });
      }
      return send(res, 405, { error: 'Método não permitido' });
    } catch (e) { return send(res, 500, { error: e.message }); }
  }

  // --- Arquivos estáticos (front) ---
  if (method === 'GET') {
    let filePath = path.join(PUBLIC_DIR, p === '/' ? 'index.html' : decodeURIComponent(p));
    if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'Proibido' });
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
    if (!fs.existsSync(filePath)) return send(res, 404, { error: 'Não encontrado' }, 'text');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
    return fs.createReadStream(filePath).pipe(res);
  }
  return send(res, 404, { error: 'Não encontrado' });
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { send(res, 500, { error: e.message }); } catch (_) {} }); });
server.listen(PORT, HOST, () => console.log('PrintFlow ouvindo em http://' + HOST + ':' + PORT));
module.exports = { server };
