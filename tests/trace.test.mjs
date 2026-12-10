// Rodar: node --test tests/trace.test.mjs
// Rastro dos saltos (x-asc-trace), nova tentativa em 404 de filme/série e registro sem dados sensíveis.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { onRequest } from '../functions/proxy.js';

let srv, base;
const env = { ASC_ALLOW_PRIVATE: '1', ASC_DEBUG: '1' };
before(async () => {
  srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/go') { r.statusCode = 302; r.setHeader('location', '/api'); r.end(); }
    else if (u.pathname === '/api') { r.end('ok'); }
    else if (u.pathname === '/movie/u/p/1.mp4') { if (/VLC/.test(q.headers['user-agent'] || '')) { r.setHeader('content-type', 'video/mp4'); r.end('FILME'); } else { r.statusCode = 404; r.end('nao'); } }
    else if (u.pathname === '/live/u/p/9.m3u8') { r.statusCode = 404; r.end('nao'); }
    else { r.statusCode = 404; r.end('x'); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const call = (path, extra = '') => onRequest({ request: new Request(`https://site.test/proxy?u=${encodeURIComponent(base + path)}${extra}`, { headers: { 'sec-fetch-site': 'same-origin', 'user-agent': 'Mozilla/5.0 Chrome' } }), env });

test('x-asc-trace lista cada salto (servidor:status), sem caminho nem credenciais', async () => {
  const r = await call('/go');
  assert.equal(r.status, 200);
  const host = new URL(base).host;
  assert.equal(r.headers.get('x-asc-trace'), `${host}:302>${host}:200`);
});

test('filme/série com 404 é tentado de novo como player (VLC) e funciona', async () => {
  const r = await call('/movie/u/p/1.mp4', '&v=1');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-asc-ua'), 'vlc');
  assert.equal(await r.text(), 'FILME');
});

test('canal ao vivo com 404 não é repetido: o 404 do provedor segue como veio, com rastro', async () => {
  const r = await call('/live/u/p/9.m3u8');
  assert.equal(r.status, 404);
  assert.match(r.headers.get('x-asc-trace') || '', /:404$/);
});

test('o registro (console.log) só traz servidor/status/tempo e nunca usuário, senha ou caminho', async () => {
  const lines = [], orig = console.log;
  console.log = (x) => lines.push(String(x));
  try { await call('/movie/u/p/1.mp4', '&v=1'); await call('/live/u/p/9.m3u8'); } finally { console.log = orig; }
  const px = lines.filter((l) => l.includes('"px":1'));
  assert.ok(px.length >= 2);
  for (const l of px) assert.doesNotMatch(l, /\/movie\/|\/live\/|u\/p|password|username/i);
  assert.ok(px.some((l) => JSON.parse(l).kind === 'vod'));
});
