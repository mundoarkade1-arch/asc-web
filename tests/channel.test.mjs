// Rodar: node --test tests/channel.test.mjs
// Lógica trazida do ASC DESK: um canal por vez, canal lento (24 h / adulto), repetição de trecho, redirecionamento interno.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { onRequest, gate } from '../functions/proxy.js';

let srv, base, hits = {};
const env = { ASC_ALLOW_PRIVATE: '1', ASC_DEBUG: '1', ASC_HEADER_MS: '150', ASC_START_RETRY_MS: '20' };
const SEG = Buffer.from('0123456789');
before(async () => {
  srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'); hits[u.pathname] = (hits[u.pathname] || 0) + 1;
    if (u.pathname === '/live.ts') { r.setHeader('content-type', 'video/mp2t'); r.write('A'); const t = setInterval(() => r.write('B'), 20); r.on('close', () => { clearInterval(t); hits.closed = (hits.closed || 0) + 1; }); }   // fluxo ao vivo sem fim
    else if (u.pathname === '/lento') { if (hits['/lento'] === 1) return; r.end('ok'); }                                  // 1º pedido nunca responde
    else if (u.pathname === '/seg.ts') {                                                                                    // 1ª resposta cai no meio
      r.setHeader('content-type', 'video/mp2t'); r.setHeader('content-length', '10');
      if (hits['/seg.ts'] === 1) { r.write(SEG.subarray(0, 4)); setTimeout(() => r.destroy(), 20); } else r.end(SEG);
    }
    else if (u.pathname === '/norange.mp4') { hits.hdr = q.headers; if (q.headers.range) { r.statusCode = 403; return r.end('no'); } r.setHeader('content-type', 'video/mp4'); r.end('FILME'); }   // recusa o Range de abertura
    else if (u.pathname === '/vlconly.mp4') { if (!/vlc/i.test(q.headers['user-agent'] || '')) { r.statusCode = 403; return r.end('no'); } r.setHeader('content-type', 'video/mp4'); r.end('FILME-VLC'); }
    else if (u.pathname === '/ligando.ts') { r.setHeader('content-type', 'video/mp2t'); if (hits['/ligando.ts'] <= 2) { r.statusCode = 404; return r.end('x'); } r.end('CANAL'); }   // canal que só liga no 3º pedido
    else if (u.pathname === '/r1') { r.statusCode = 302; r.setHeader('location', '/dir/r2.m3u8'); r.end(); }
    else if (u.pathname === '/dir/r2.m3u8') { r.setHeader('content-type', 'application/vnd.apple.mpegurl'); r.end('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg.ts\n'); }
    else if (u.pathname === '/movie.mp4') { const rg = q.headers.range; r.setHeader('content-type', 'video/mp4'); if (rg) { r.statusCode = 206; r.setHeader('content-range', 'bytes 0-3/10'); r.end('abcd'); } else r.end('abcdefghij'); }
    else { r.statusCode = 404; r.end('x'); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const call = (path, qs = '', headers = {}) =>
  onRequest({ request: new Request('https://site.test/proxy?u=' + encodeURIComponent(base + path) + qs, { headers: { 'sec-fetch-site': 'same-origin', ...headers } }), env });

test('um canal por vez: abrir o canal 2 cancela o fluxo aberto do canal 1', async () => {
  const a = await call('/live.ts', '&c=aaaaaa01.1');
  assert.equal(a.status, 200);
  const rd = a.body.getReader(); await rd.read();
  const b = await call('/movie.mp4', '&c=aaaaaa01.2');          // número maior: cancela tudo do canal anterior
  assert.equal(b.status, 200);
  await assert.rejects(async () => { for (let k = 0; k < 200; k++) { const { done } = await rd.read(); if (done) throw new Error('fim'); } });
  await b.body.cancel();
});
test('pedido atrasado de um canal já trocado é recusado sem ir ao provedor', async () => {
  await call('/movie.mp4', '&c=bbbbbb02.5').then((r) => r.body.cancel());
  const before = hits['/movie.mp4'];
  const old = await call('/movie.mp4', '&c=bbbbbb02.4');
  assert.equal(old.status, 409); assert.equal(old.headers.get('x-asc-why'), 'stale'); assert.equal(hits['/movie.mp4'], before);
});
test('sessões diferentes não se atrapalham', async () => {
  const a = await call('/live.ts', '&c=cccccc03.1'); const rd = a.body.getReader(); await rd.read();
  await call('/movie.mp4', '&c=dddddd04.9').then((r) => r.body.cancel());   // outra sessão trocando de canal
  const { done } = await rd.read(); assert.equal(done, false);               // o fluxo da primeira segue
  await rd.cancel();
});
test('release (player fechou o canal) cancela o que ficou aberto', async () => {
  const a = await call('/live.ts', '&c=eeeeee05.1'); const rd = a.body.getReader(); await rd.read();
  const rel = await onRequest({ request: new Request('https://site.test/proxy?release=eeeeee05.2', { headers: { 'sec-fetch-site': 'same-origin' } }), env });
  assert.equal(rel.status, 204);
  await assert.rejects(async () => { for (let k = 0; k < 200; k++) { const { done } = await rd.read(); if (done) throw new Error('fim'); } });
  assert.equal((await onRequest({ request: new Request('https://site.test/proxy?release=x.1'), env })).status, 403);   // só do próprio site
});
test('gate: sem número, ou número inválido, não restringe nada', () => {
  assert.equal(gate('', undefined).stale, undefined); assert.equal(gate('lixo', undefined).stale, undefined);
  assert.equal(gate('ffffff06.3', undefined).stale, undefined); assert.equal(gate('ffffff06.2', undefined).stale, true); assert.equal(gate('ffffff06.3', undefined).stale, undefined);
});
test('sem espera: pedido de vídeo que o servidor não responde dá 504; canal lento (s=1) repete uma vez e abre', async () => {
  hits['/lento'] = 0;
  const lento = await call('/lento', '&c=gggggg07.1&s=1'); assert.equal(lento.status, 200); assert.equal(await lento.text(), 'ok'); assert.equal(hits['/lento'], 2);
  hits['/lento'] = 0;
  const normal = await call('/lento', '&c=gggggg07.2'); assert.equal(normal.status, 504); assert.equal(normal.headers.get('x-asc-why'), 'timeout'); assert.equal(normal.headers.get('x-asc-error'), '1');
});
test('trecho que cai no meio é baixado de novo e chega inteiro', async () => {
  hits['/seg.ts'] = 0;
  const r = await call('/seg.ts', '&c=hhhhhh08.1'); assert.equal(r.status, 200);
  assert.equal(await r.text(), '0123456789'); assert.equal(hits['/seg.ts'], 2); assert.equal(r.headers.get('content-length'), '10');
});
test('playlist depois de redirecionamento: trechos relativos usam o endereço FINAL', async () => {
  const t = await (await call('/r1')).text();
  assert.ok(t.includes('/proxy?u=' + encodeURIComponent(base + '/dir/seg.ts')), t);
});
test('filme com Range segue em streaming (206) e não é bufferizado', async () => {
  const r = await call('/movie.mp4', '&c=iiiiii09.1', { range: 'bytes=0-3', 'sec-fetch-dest': 'video' });
  assert.equal(r.status, 206); assert.equal(await r.text(), 'abcd');
});

test('filme (v=1): pede como player, sem Accept-Language, e informa o servidor final', async () => {
  const r = await call('/movie.mp4', '&c=jjjjjj10.1&v=1', { range: 'bytes=0-', 'accept-language': 'pt-BR', accept: 'video/webm,video/*', 'sec-fetch-dest': 'video' });
  assert.equal(r.status, 206); assert.equal(r.headers.get('x-asc-final'), new URL(base).host); assert.equal(r.headers.get('x-asc-hops'), '0');
  assert.equal(hits.hdr?.['accept-language'], undefined);
});
test('filme: servidor recusa o Range de abertura → o proxy tenta sem Range e abre', async () => {
  const r = await call('/norange.mp4', '&c=kkkkkk11.1&v=1', { range: 'bytes=0-', 'sec-fetch-dest': 'video' });
  assert.equal(r.status, 200); assert.equal(await r.text(), 'FILME'); assert.equal(r.headers.get('x-asc-ua'), 'norange');
  const canal = await call('/norange.mp4', '&c=kkkkkk11.2', { range: 'bytes=0-', 'sec-fetch-dest': 'video' });   // fora do modo filme não tira o Range
  assert.equal(canal.status, 403);
});
test('servidor que só aceita VLC: o proxy tenta como VLC e abre', async () => {
  const r = await call('/vlconly.mp4', '&c=llllll12.1&v=1', { 'user-agent': 'Mozilla/5.0 Chrome/130' });
  assert.equal(r.status, 200); assert.equal(await r.text(), 'FILME-VLC'); assert.equal(r.headers.get('x-asc-ua'), 'vlc');
});

test('canal lento (s=1, f=1) que o provedor ainda está ligando (404): o proxy espera e repete, e o canal abre', async () => {
  hits['/ligando.ts'] = 0;
  const r = await call('/ligando.ts', '&c=mmmmmm13.1&s=1&f=1'); assert.equal(r.status, 200); assert.equal(await r.text(), 'CANAL'); assert.equal(hits['/ligando.ts'], 3);
});
test('sem f=1 (trecho HLS) ou sem s=1 (canal normal), 404 não é repetido', async () => {
  hits['/ligando.ts'] = 0;
  const seg = await call('/ligando.ts', '&c=nnnnnn14.1&s=1'); assert.equal(seg.status, 404); assert.equal(hits['/ligando.ts'], 1);
  hits['/ligando.ts'] = 0;
  const normal = await call('/ligando.ts', '&c=nnnnnn14.2&f=1'); assert.equal(normal.status, 404); assert.equal(hits['/ligando.ts'], 1);
});
test('canal que continua 404 depois das repetições devolve 404 (e só repete 2 vezes)', async () => {
  hits['/ligando.ts'] = -100;
  const r = await call('/ligando.ts', '&c=oooooo15.1&s=1&f=1'); assert.equal(r.status, 404); assert.equal(hits['/ligando.ts'], -97);
});
test('trocar de canal durante a espera da repetição cancela sem ir ao provedor de novo', async () => {
  hits['/ligando.ts'] = -100;
  const slow = { ...env, ASC_START_RETRY_MS: '300' };
  const p = onRequest({ request: new Request('https://site.test/proxy?u=' + encodeURIComponent(base + '/ligando.ts') + '&c=pppppp16.1&s=1&f=1', { headers: { 'sec-fetch-site': 'same-origin' } }), env: slow });
  await new Promise((r) => setTimeout(r, 80));
  await onRequest({ request: new Request('https://site.test/proxy?release=pppppp16.2', { headers: { 'sec-fetch-site': 'same-origin' } }), env: slow });
  const r = await p; assert.equal(r.status, 499); assert.equal(hits['/ligando.ts'], -99);
});
