// Servidor Node (Render, Railway, VPS...): serve o site e a rota /proxy, com o proxy de functions/proxy.js.
// Os arquivos internos respondem 404.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize, sep } from 'node:path';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { onRequest, blockedHost } from './functions/proxy.js';
import { makeLimiter } from './functions/limit.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const INTERNAL = /^\/(server\.mjs|main\.js|package(-lock)?\.json|worker\.js|wrangler\.jsonc|README\.md|_headers|\.assetsignore|\.git|node_modules(\/|$)|functions(\/|$)|tests(\/|$))/;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
/* Impede o proxy de ser usado para chegar a rede interna: um nome público que aponte para endereço privado é recusado (true = bloquear). */
const dns = new Map();
const guard = async (host) => {
  const h = host.replace(/^\[|\]$/g, '');
  if (isIP(h)) return false;   // IP escrito direto já foi conferido por blockedHost
  const c = dns.get(h); if (c && Date.now() - c.t < 60000) return c.v;
  let v = false; try { v = (await lookup(h, { all: true })).some((x) => blockedHost(x.address)); } catch { /* sem resposta do DNS: o pedido falha sozinho */ }
  if (dns.size > 500) dns.clear(); dns.set(h, { t: Date.now(), v }); return v;
};
const ENV = { ...process.env, guard };
/* Limite por IP (ASC_RATE=0 desliga). O IP vem dos cabeçalhos do balanceador. */
const lim = process.env.ASC_RATE === '0' ? null : makeLimiter({ perMin: Number(process.env.ASC_RATE) || 4000 });
if (lim) setInterval(() => lim.sweep(), 60000).unref();
const ipOf = (req) => String(req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '');
// Cabeçalhos de segurança de todas as respostas do site.
const SEC = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; media-src 'self' blob: https: http:; connect-src 'self' https:; worker-src blob:; font-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000',
};
const cache = (p) => p.startsWith('/assets/fonts/') ? 'public, max-age=604800, immutable'
  : p.startsWith('/assets/vendor/') ? 'public, max-age=86400, stale-while-revalidate=604800' : 'no-cache';
const notFound = (res) => { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }); res.end('Não encontrado'); };

const server = http.createServer(async (req, res) => {
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ac.abort(); });   // navegador fechou: cancela o pedido ao provedor
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (url.pathname === '/proxy') {
      if (lim && !url.searchParams.has('release') && !url.searchParams.has('ping')) {
        const ip = ipOf(req);
        if (!lim.take(ip)) { res.writeHead(429, { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '30', 'x-asc-error': '1' }); return res.end('Muitos pedidos. Aguarde um pouco.'); }
        res.on('close', () => lim.done(ip));
      }
      const request = new Request(url, { method: req.method, headers: req.headers, signal: ac.signal });
      const r = await onRequest({ request, env: ENV });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (!r.body || req.method === 'HEAD') return res.end();
      return Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
    }
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { return notFound(res); }
    if (p.endsWith('/')) p += 'index.html';
    if (INTERNAL.test(p) || p.includes('\0')) return notFound(res);
    const file = normalize(join(ROOT, p));
    if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) return notFound(res);
    const st = await stat(file).catch(() => null);
    if (!st?.isFile()) return notFound(res);
    res.writeHead(200, { ...SEC, 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': cache(p) });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  } catch { if (!res.headersSent) { res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); } res.end('Erro interno'); }
});
/* O balanceador do Render mantém conexões abertas por mais de 60 s; com o padrão do Node (5 s) ele às vezes reaproveita uma conexão já fechada e dá erro 502 sem motivo. */
server.keepAliveTimeout = 120000; server.headersTimeout = 125000;
server.listen(Number(process.env.PORT) || 10000, '0.0.0.0', () => console.log('ASC web no ar'));
// Um erro solto num pedido não derruba o servidor (reiniciar leva ~1 min no plano grátis).
process.on('uncaughtException', (e) => console.error('erro', e?.message || e));
process.on('unhandledRejection', (e) => console.error('erro', e?.message || e));
/* Plano grátis do Render dorme após 15 min sem visitas e a 1ª abertura leva ~1 min. Um pedido a si mesmo a cada 10 min mantém acordado
   (750 h grátis por mês cobrem 1 serviço ligado o mês todo; para desligar, apague este bloco). RENDER_EXTERNAL_URL só existe no Render. */
if (process.env.RENDER_EXTERNAL_URL) setInterval(() => fetch(process.env.RENDER_EXTERNAL_URL + '/').catch(() => {}), 10 * 60 * 1000).unref();
