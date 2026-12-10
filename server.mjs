// Servidor Node (Render, Railway, VPS...): serve o site e a rota /proxy, com o mesmo proxy do Cloudflare (functions/proxy.js).
// Os arquivos internos respondem 404.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize, sep } from 'node:path';
import { onRequest } from './functions/proxy.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const INTERNAL = /^\/(server\.mjs|main\.js|package(-lock)?\.json|worker\.js|wrangler\.jsonc|README\.md|_headers|\.assetsignore|\.git|node_modules(\/|$)|functions(\/|$)|tests(\/|$))/;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
// Mesmos cabeçalhos de segurança do arquivo _headers.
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

http.createServer(async (req, res) => {
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ac.abort(); });   // navegador fechou: cancela o pedido ao provedor
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (url.pathname === '/proxy') {
      const request = new Request(url, { method: req.method, headers: req.headers, signal: ac.signal });
      const r = await onRequest({ request, env: process.env });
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
}).listen(Number(process.env.PORT) || 10000, '0.0.0.0', () => console.log('ASC web no ar'));
