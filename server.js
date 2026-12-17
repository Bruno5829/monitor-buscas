// Monitor de Buscas 24h — servidor independente (sem Muse, sem dependências)
// Uso: node server.js   |   Porta: PORT (padrão 3000)
// Opcional: ACCESS_TOKEN=segredo  (exige esse token na API e na tela)
// Opcional: ALERT_WEBHOOK_URL=https://... (recebe POST JSON quando um preço cruza o limite)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');
const TOKEN = process.env.ACCESS_TOKEN || '';
const WEBHOOK = process.env.ALERT_WEBHOOK_URL || '';

// Links/limite do PS5 podem vir de variáveis de ambiente (PS5_URLS, PS5_THRESHOLD).
// Isso importa em hospedagem gratuita com disco temporário (ex.: Render free):
// se o servidor reiniciar e perder o data.json, a busca do PS5 volta sozinha.
const ENV_URLS = (process.env.PS5_URLS || '').split(/[\n,]+/).map(x => x.trim()).filter(x => /^https?:\/\//.test(x));
const ENV_THRESHOLD = Number(process.env.PS5_THRESHOLD) || 3000;
function seed() {
  return {
    monitors: [{
      id: crypto.randomUUID(), name: 'PlayStation 5', query: 'PlayStation 5',
      threshold: ENV_THRESHOLD, intervalMinutes: 60, active: true, urls: [...ENV_URLS],
      createdAt: new Date().toISOString(), lastCheckAt: null, lastPrice: null, lastUrl: null,
    }],
    checks: [], alerts: [],
  };
}
let db;
try { db = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch { db = seed(); save(); }
// Reaplica os links do ambiente a cada subida (sobrevive a reinício sem disco).
if (ENV_URLS.length) {
  let ps5 = db.monitors.find(m => m.name === 'PlayStation 5');
  if (!ps5) { ps5 = seed().monitors[0]; db.monitors.unshift(ps5); }
  ps5.urls = [...new Set([...(ps5.urls || []), ...ENV_URLS])];
  ps5.threshold = ENV_THRESHOLD;
  save();
}
function save() { fs.writeFileSync(DATA, JSON.stringify(db, null, 2)); }

// ---------- Extração de preço de uma página de produto ----------
function parseBRL(s) {
  if (typeof s === 'number') return s > 0 ? s : null;
  if (!s) return null;
  const clean = String(s).replace(/[^\d.,]/g, '');
  if (!clean) return null;
  // 4.047,91 -> 4047.91 ; 4047.91 -> 4047.91 ; 3.000 -> 3000
  let n;
  if (clean.includes(',')) n = parseFloat(clean.replace(/\./g, '').replace(',', '.'));
  else if (/^\d{1,3}(\.\d{3})+$/.test(clean)) n = parseFloat(clean.replace(/\./g, ''));
  else n = parseFloat(clean);
  return Number.isFinite(n) && n > 0 ? n : null;
}
function extractPrice(html) {
  // 1) JSON-LD (schema.org Product/Offer) — formato que a maioria das lojas publica
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o) => {
        if (!o || typeof o !== 'object') return null;
        if (o.price != null) { const p = parseBRL(o.price); if (p) return p; }
        if (o.lowPrice != null) { const p = parseBRL(o.lowPrice); if (p) return p; }
        for (const v of Object.values(o)) { const p = walk(v); if (p) return p; }
        return null;
      };
      const p = walk(JSON.parse(m[1]));
      if (p) return p;
    } catch { /* JSON-LD inválido: segue */ }
  }
  // 2) Meta tags de preço
  const meta = html.match(/<meta[^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount|price)["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount)["']/i);
  if (meta) { const p = parseBRL(meta[1]); if (p) return p; }
  // 3) Primeiro "R$ x.xxx,xx" visível (último recurso)
  const brl = html.match(/R\$\s*([\d.]+,\d{2})/);
  return brl ? parseBRL(brl[1]) : null;
}
async function fetchPrice(url) {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MonitorBuscas/1.0)', 'Accept-Language': 'pt-BR' },
    signal: AbortSignal.timeout(20000), redirect: 'follow',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return extractPrice(await r.text());
}


// ---------- Descoberta automática de lojas (comparadores) ----------
// O app procura sozinho: consulta Zoom e Buscapé (que agregam dezenas de lojas)
// pelo termo da busca e lê as ofertas publicadas. Assim ele não depende de
// links colados manualmente — loja nova com preço bom entra sozinha.
const EXCLUDE = /jogo|game|minecraft|controle|dualsense|headset|headphone|fone|capa|suporte|carregador|base|skin|adesivo/i;
function offersFromComparador(html, source, searchUrl, query, threshold) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  let data; try { data = JSON.parse(m[1]); } catch { return []; }
  const found = [];
  const q = String(query || '').toLowerCase();
  const wantsPS5 = /playstation\s*5|ps5/.test(q);
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    const name = o.name || o.title || o.productName;
    const price = typeof o.price === 'number' ? o.price : (typeof o.minPrice === 'number' ? o.minPrice : null);
    if (typeof name === 'string' && price) {
      const n = name.toLowerCase();
      const matches = wantsPS5 ? /playstation\s*5|console ps5|ps5/.test(n)
        : q.split(/\s+/).filter(w => w.length > 2).every(w => n.includes(w));
      // Piso de preço: ignora acessório/jogo barato que escapou do filtro de nome.
      const floor = Math.max(300, (threshold || 0) * 0.4);
      if (matches && !EXCLUDE.test(name) && price >= floor) found.push({ url: searchUrl, price, source: `${source}: ${name.trim()}` });
    }
    for (const v of Object.values(o)) walk(v);
  })(data);
  return found;
}
async function discoverOffers(m) {
  const q = encodeURIComponent(m.query || m.name || '');
  const sites = [
    ['Zoom', `https://www.zoom.com.br/search?q=${q}`],
    ['Buscapé', `https://www.buscape.com.br/search?q=${q}`],
  ];
  const all = [];
  for (const [source, url] of sites) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MonitorBuscas/1.0)', 'Accept-Language': 'pt-BR' }, signal: AbortSignal.timeout(20000), redirect: 'follow' });
      if (r.ok) all.push(...offersFromComparador(await r.text(), source, url, m.query || m.name, m.threshold));
    } catch { /* comparador fora do ar: segue com o outro */ }
  }
  // Mantém só a oferta mais barata de cada comparador + as 5 mais baratas no geral.
  return all.sort((a, b) => a.price - b.price).slice(0, 5);
}

// ---------- Verificação de um monitor ----------
async function checkMonitor(m, reason = 'agendada') {
  const results = [];
  for (const url of m.urls || []) {
    try { const price = await fetchPrice(url); if (price) results.push({ url, price }); }
    catch (e) { results.push({ url, error: String(e.message || e) }); }
  }
  try { results.push(...await discoverOffers(m)); } catch { /* descoberta é bônus: links manuais seguem valendo */ }
  const found = results.filter(r => r.price).sort((a, b) => a.price - b.price);
  const best = found[0] || null;
  const check = { id: crypto.randomUUID(), monitorId: m.id, at: new Date().toISOString(), reason, results, bestPrice: best?.price ?? null, bestUrl: best?.url ?? null };
  db.checks.unshift(check); db.checks = db.checks.slice(0, 500);
  m.lastCheckAt = check.at;
  if (best) {
    const crossed = best.price < m.threshold && !(m.lastPrice != null && m.lastPrice < m.threshold);
    m.lastPrice = best.price; m.lastUrl = best.url;
    if (crossed) {
      const alert = { id: crypto.randomUUID(), monitorId: m.id, at: check.at, name: m.name, price: best.price, threshold: m.threshold, url: best.url, read: false };
      db.alerts.unshift(alert);
      if (WEBHOOK) fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(alert) }).catch(() => {});
    }
  }
  save();
  return check;
}

// Relógio próprio: roda sozinho, 24h, enquanto o servidor estiver ligado.
const clock = setInterval(async () => {
  const now = Date.now();
  for (const m of db.monitors) {
    if (!m.active) continue;
    const due = !m.lastCheckAt || now - Date.parse(m.lastCheckAt) >= (m.intervalMinutes || 60) * 60000;
    if (due) { try { await checkMonitor(m); } catch { /* próxima rodada tenta de novo */ } }
  }
}, 30000);
clock.unref(); // não segura o processo sozinho (testes); com o servidor no ar, ele dispara normalmente

// ---------- HTTP (API + PWA) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function body(req) {
  return new Promise((resolve) => { let s = ''; req.on('data', c => s += c); req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { resolve({}); } }); });
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/healthz') return send(res, 200, { ok: true }); // público: saúde/despertador
  if (u.pathname.startsWith('/api/')) {
    if (TOKEN && req.headers['x-access-token'] !== TOKEN) return send(res, 401, { error: 'token inválido' });
    if (req.method === 'GET' && u.pathname === '/api/state') return send(res, 200, db);
    if (req.method === 'POST' && u.pathname === '/api/monitors') {
      const b = await body(req);
      const m = { id: crypto.randomUUID(), name: String(b.name || 'Busca'), query: String(b.query || b.name || ''), threshold: Number(b.threshold) || 0, intervalMinutes: Math.max(5, Number(b.intervalMinutes) || 60), active: true, urls: Array.isArray(b.urls) ? b.urls.filter(x => /^https?:\/\//.test(x)) : [], createdAt: new Date().toISOString(), lastCheckAt: null, lastPrice: null, lastUrl: null };
      db.monitors.unshift(m); save(); checkMonitor(m, 'criação').catch(() => {}); return send(res, 201, m);
    }
    const match = u.pathname.match(/^\/api\/monitors\/([\w-]+)(\/(check|toggle))?$/);
    if (match) {
      const m = db.monitors.find(x => x.id === match[1]);
      if (!m) return send(res, 404, { error: 'não encontrado' });
      if (req.method === 'DELETE' && !match[2]) { db.monitors = db.monitors.filter(x => x.id !== m.id); save(); return send(res, 200, { ok: true }); }
      if (req.method === 'PATCH' && !match[2]) {
        const b = await body(req);
        if (b.threshold != null) m.threshold = Number(b.threshold);
        if (b.intervalMinutes != null) m.intervalMinutes = Math.max(5, Number(b.intervalMinutes));
        if (Array.isArray(b.urls)) m.urls = b.urls.filter(x => /^https?:\/\//.test(x));
        if (b.name) m.name = String(b.name);
        save(); return send(res, 200, m);
      }
      if (req.method === 'POST' && match[3] === 'toggle') { m.active = !m.active; save(); return send(res, 200, m); }
      if (req.method === 'POST' && match[3] === 'check') return send(res, 200, await checkMonitor(m, 'manual'));
    }
    if (req.method === 'POST' && u.pathname === '/api/alerts/read') { db.alerts.forEach(a => a.read = true); save(); return send(res, 200, { ok: true }); }
    return send(res, 404, { error: 'rota não encontrada' });
  }
  const file = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(res, 404, 'não encontrado', 'text/plain');
  send(res, 200, fs.readFileSync(full), MIME[path.extname(full)] || 'application/octet-stream');
});
if (require.main === module) server.listen(PORT, '0.0.0.0', () => console.log(`Monitor de Buscas 24h em http://localhost:${PORT}`));
module.exports = { extractPrice, parseBRL, checkMonitor, discoverOffers, offersFromComparador, server };
