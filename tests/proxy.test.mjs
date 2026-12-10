// Rodar: node --test tests/proxy.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { onRequest, blockedHost, rewriteHls } from '../functions/proxy.js';

let srv, base;
const env = { ASC_ALLOW_PRIVATE: '1' };            // o servidor de teste está em 127.0.0.1
const HLS = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:4,\nseg1.ts\n#EXTINF:4,\nhttp://cdn.example/seg2.ts\n';
before(async () => {
  srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/api') { r.setHeader('content-type', 'text/html'); r.end('{"user_info":{"auth":1}}'); }
    else if (u.pathname === '/live/1.m3u8') { r.setHeader('content-type', 'application/vnd.apple.mpegurl'); r.end(HLS); }
    else if (u.pathname === '/lista.m3u') { r.end('#EXTM3U\n#EXTINF:-1,Canal\nhttp://a/b.m3u8\n'); }
    else if (u.pathname === '/go') { r.statusCode = 302; r.setHeader('location', '/api'); r.end(); }
    else if (u.pathname === '/v.mp4') { const rg = q.headers.range; r.setHeader('content-type', 'video/mp4'); r.setHeader('accept-ranges', 'bytes'); if (rg) { r.statusCode = 206; r.setHeader('content-range', 'bytes 0-3/10'); r.end('abcd'); } else r.end('0123456789'); }
    else if (u.pathname === '/seg1.ts') { r.setHeader('content-type', 'binary/octet-stream'); r.end('TSDATA'); }
    else if (u.pathname === '/capa1.jpg') { r.setHeader('content-type', 'image/jpg'); r.end('JPG'); }
    else if (u.pathname === '/capa2.png') { r.setHeader('content-type', 'application/octet-stream'); r.end('PNG'); }
    else if (u.pathname === '/capa3.webp') { r.setHeader('content-type', 'text/plain'); r.end('WEBP'); }
    else if (u.pathname === '/film.mkv') { r.setHeader('content-type', 'text/html'); r.end('MKVDATA'); }
    else if (u.pathname === '/evil.html') { r.setHeader('content-type', 'text/html'); r.end('<script>alert(1)</script>'); }
    else if (u.pathname === '/ua') { if (/VLC/.test(q.headers['user-agent'] || '')) r.end('ok'); else { r.statusCode = 403; r.end('no'); } }
    else if (u.pathname === '/sempre403') { r.statusCode = 403; r.end('no'); }
    else { r.statusCode = 404; r.end('x'); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const call = (target, { headers = { 'sec-fetch-site': 'same-origin' }, method = 'GET', e = env } = {}) =>
  onRequest({ request: new Request('https://site.test/proxy?u=' + encodeURIComponent(target), { method, headers }), env: e });

test('exige chamada do próprio site e só GET/HEAD', async () => {
  assert.equal((await call(base + '/api', { headers: {} })).status, 403);
  assert.equal((await call(base + '/api', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call(base + '/api', { method: 'POST' })).status, 405);
});
test('endereços inválidos, com senha embutida ou privados são recusados', async () => {
  assert.equal((await call('not a url')).status, 400);
  assert.equal((await call('ftp://x/y')).status, 400);
  assert.equal((await call('http://u:p@example.com/')).status, 400);
  assert.equal((await call('http://127.0.0.1/', { e: {} })).status, 403);
  assert.equal((await call('http://localhost:8080/', { e: {} })).status, 403);
  for (const h of ['10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '[::1]', '0.0.0.0']) assert.ok(blockedHost(h), h);
  for (const h of ['example.com', '8.8.8.8', '172.32.0.1']) assert.ok(!blockedHost(h), h);
});
test('JSON da API (mesmo com content-type text/html) sai como text/plain', async () => {
  const r = await call(base + '/api'); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/plain/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await r.json()).user_info.auth, 1);
});
test('HTML do servidor de origem não é servido como HTML', async () => {
  const r = await call(base + '/evil.html'); assert.match(r.headers.get('content-type'), /^text\/plain/); assert.match(r.headers.get('content-security-policy'), /sandbox/);
});
test('playlist HLS: segmentos, chaves e links absolutos passam pelo proxy', async () => {
  const t = await (await call(base + '/live/1.m3u8')).text();
  assert.ok(t.includes('URI="/proxy?u=' + encodeURIComponent(base + '/live/key.bin') + '"'));
  assert.ok(t.includes('/proxy?u=' + encodeURIComponent(base + '/live/seg1.ts')));
  assert.ok(t.includes('/proxy?u=' + encodeURIComponent('http://cdn.example/seg2.ts')));
  assert.ok(!/^seg1\.ts$/m.test(t));
});
test('lista M3U de canais não é reescrita', async () => {
  assert.equal(await (await call(base + '/lista.m3u')).text(), '#EXTM3U\n#EXTINF:-1,Canal\nhttp://a/b.m3u8\n');
});
test('redirecionamento é seguido pelo próprio proxy (mantém o Range e revalida o host)', async () => {
  const r = await call(base + '/go'); assert.equal(r.status, 200); assert.equal((await r.json()).user_info.auth, 1);
});
test('vídeo: repassa Range, 206 e cabeçalhos de faixa', async () => {
  const r = await call(base + '/v.mp4', { headers: { 'sec-fetch-site': 'same-origin', range: 'bytes=0-3' } });
  assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 0-3/10'); assert.equal(r.headers.get('content-type'), 'video/mp4'); assert.equal(await r.text(), 'abcd');
});
test('origem fora do ar → 502; 404 da origem é repassado', async () => {
  assert.equal((await call('http://127.0.0.1:1/x')).status, 502);
  assert.equal((await call(base + '/nada')).status, 404);
});
test('rewriteHls ignora linhas vazias e comentários sem URI', () => {
  assert.equal(rewriteHls('#EXTM3U\n\n#EXT-X-ENDLIST', 'http://a/b.m3u8'), '#EXTM3U\n\n#EXT-X-ENDLIST');
});

test('mídia com tipo errado do servidor (binary/octet-stream, text/html em .mkv) sai como mídia; HTML comum continua bloqueado', async () => {
  assert.equal((await call(base + '/seg1.ts')).headers.get('content-type'), 'application/octet-stream');
  assert.equal((await call(base + '/film.mkv')).headers.get('content-type'), 'application/octet-stream');
  const evil = await call(base + '/evil.html');
  assert.match(evil.headers.get('content-type'), /^text\/plain/);
  assert.match(evil.headers.get('content-security-policy'), /sandbox/);
});

test('erros do próprio proxy levam x-asc-error; erro do servidor IPTV não', async () => {
  assert.equal((await call(base + '/api', { headers: {} })).headers.get('x-asc-error'), '1');
  assert.equal((await call(base + '/nao-existe')).headers.get('x-asc-error'), null);
});

test('403 do provedor: tenta uma vez como VLC e, se funcionar, devolve o conteúdo', async () => {
  const r = await call(base + '/ua', { headers: { 'sec-fetch-site': 'same-origin', 'user-agent': 'Mozilla/5.0 Chrome/120' } });
  assert.equal(r.status, 200); assert.equal(await r.text(), 'ok');
});
test('403 que continua 403 depois da segunda tentativa é repassado como 403', async () => {
  const r = await call(base + '/sempre403', { headers: { 'sec-fetch-site': 'same-origin', 'user-agent': 'Mozilla/5.0 Chrome/120' } });
  assert.equal(r.status, 403); assert.equal(r.headers.get('x-asc-error'), null);
});

test('parseHead lê status e cabeçalhos da resposta crua e guarda o começo do corpo', async () => {
  const { parseHead } = await import('../functions/proxy.js');
  const enc = new TextEncoder();
  assert.equal(parseHead(enc.encode('HTTP/1.1 206 Partial\r\nContent-Type: video/mp4\r\n')), null);   // ainda incompleto
  const h = parseHead(enc.encode('HTTP/1.1 206 Partial Content\r\nContent-Type: video/mp4\r\nConnection: close\r\nContent-Range: bytes 0-3/10\r\n\r\nabcd'));
  assert.equal(h.status, 206);
  assert.equal(h.headers.get('content-type'), 'video/mp4');
  assert.equal(h.headers.get('content-range'), 'bytes 0-3/10');
  assert.equal(h.headers.has('connection'), false);
  assert.equal(new TextDecoder().decode(h.rest), 'abcd');
  assert.equal(parseHead(enc.encode('lixo\r\n\r\n')).bad, true);
});

test('capas: tipo errado (image/jpg) ou genérico (octet-stream, text/plain) saem como imagem quando o navegador pede imagem; sem isso, nada muda', async () => {
  const img = { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'image' };
  assert.equal((await call(base + '/capa1.jpg', { headers: img })).headers.get('content-type'), 'image/jpeg');
  assert.equal((await call(base + '/capa2.png', { headers: img })).headers.get('content-type'), 'image/png');
  const w = await call(base + '/capa3.webp', { headers: img });
  assert.equal(w.headers.get('content-type'), 'image/webp');
  assert.equal(await w.text(), 'WEBP');   // não foi lida como texto
  assert.match((await call(base + '/capa2.png')).headers.get('content-type'), /octet-stream/);   // fora de <img>, igual a antes
});
