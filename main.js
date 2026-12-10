// Entrada para o Deno Deploy (alternativa ao Cloudflare): serve o site e a rota /proxy (mesmo proxy de functions/proxy.js).
// Os arquivos internos respondem 404, como no worker.js do Cloudflare.
import { onRequest } from './functions/proxy.js';

const INTERNAL = /^\/(main\.js|worker\.js|wrangler\.jsonc|README\.md|_headers|\.assetsignore|\.git|functions(\/|$)|tests(\/|$))/;
const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', ico: 'image/x-icon', woff2: 'font/woff2', webmanifest: 'application/manifest+json',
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
const notFound = () => new Response('Não encontrado', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' } });

Deno.serve(async (request) => {
  const { pathname } = new URL(request.url);
  if (pathname === '/proxy') return onRequest({ request, env: {} });
  let p;
  try { p = decodeURIComponent(pathname); } catch { return notFound(); }
  if (p.endsWith('/')) p += 'index.html';
  if (INTERNAL.test(p) || p.includes('..') || p.includes('\\')) return notFound();
  try {
    const file = await Deno.open(new URL('.' + p, import.meta.url));
    const ext = p.split('.').pop().toLowerCase();
    return new Response(request.method === 'HEAD' ? null : file.readable, {
      headers: { ...SEC, 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': cache(p) },
    });
  } catch { return notFound(); }
});
