// Rodar: node --test tests/vodfix.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idOf, pickUrl, findInList } from '../assets/js/vodfix.js';

const LISTA = `#EXTM3U
#EXTINF:-1 tvg-id="" group-title="Canais",Globo
http://a.test:8080/live/user/pass/11.ts
#EXTINF:-1 group-title="Filmes",Patrulha Canina
http://cdn7.test:25461/movie/user/pass/100.mkv
#EXTINF:-1 group-title="Filmes",Outro
http://a.test:8080/movie/user/pass/1000.mp4
#EXTINF:-1 group-title="Séries",Casa do Lago S01E01
http://cdn7.test:25461/series/user/pass/200.mp4
`;
test('idOf lê o número do filme/episódio do endereço montado pela API', () => {
  assert.equal(idOf('http://a.test:8080/movie/user/pass/100.mp4'), '100'); assert.equal(idOf('http://a.test/series/u/p/200.mkv?x=1'), '200'); assert.equal(idOf('http://a.test/live/u/p/5.ts'), '');
});
test('pickUrl acha o endereço exato do item (100 não confunde com 1000) e respeita filme/série', () => {
  assert.equal(pickUrl(LISTA, 'movie', '100'), 'http://cdn7.test:25461/movie/user/pass/100.mkv');
  assert.equal(pickUrl(LISTA, 'movie', '1000'), 'http://a.test:8080/movie/user/pass/1000.mp4');
  assert.equal(pickUrl(LISTA, 'series', '200'), 'http://cdn7.test:25461/series/user/pass/200.mp4');
  assert.equal(pickUrl(LISTA, 'movie', '200'), ''); assert.equal(pickUrl(LISTA, 'movie', '999'), '');
});
test('findInList lê a lista aos poucos (em pedaços cortados no meio), acha o item e para de ler', async () => {
  const real = globalThis.fetch; let cancelled = false, calls = [];
  const bytes = new TextEncoder().encode(LISTA + 'x'.repeat(5000));
  globalThis.fetch = async (u) => { calls.push(u); let i = 0; return new Response(new ReadableStream({ pull(c) { if (i >= bytes.length) return c.close(); c.enqueue(bytes.slice(i, i += 37)); }, cancel() { cancelled = true; } })); };
  try {
    const got = await findInList({ base: 'http://a.test:8080', u: 'user', p: 'p@ss' }, 'http://a.test:8080/movie/user/pass/100.mp4');
    assert.equal(got, 'http://cdn7.test:25461/movie/user/pass/100.mkv'); assert.ok(cancelled, 'parou de baixar depois de achar');
    assert.ok(calls[0].startsWith('/proxy?u=') && decodeURIComponent(calls[0]).includes('get.php?username=user&password=p%40ss&type=m3u_plus'));
    assert.equal(await findInList({ base: 'http://a.test:8080', u: 'u', p: 'p' }, 'http://a.test:8080/movie/u/p/555.mp4'), '');
  } finally { globalThis.fetch = real; }
});

import { m3uText, m3uName, openable } from '../assets/js/vodfix.js';
test('m3uText monta uma lista de um item só, sem quebrar linha no título nem no endereço', () => {
  const t = m3uText('Patrulha, Canina\nS01E01', 'http://a.test:8080/movie/u/p/1.mp4\r\nhttp://x');
  assert.equal(t, '#EXTM3U\n#EXTINF:-1,Patrulha  Canina S01E01\nhttp://a.test:8080/movie/u/p/1.mp4http://x\n');
});
test('m3uName tira caracteres que o Windows não aceita e usa .m3u', () => {
  assert.equal(m3uName('Patrulha Canina: Uma Aventura (2026)'), 'Patrulha_Canina_Uma_Aventura_(2026).m3u');
  assert.equal(m3uName(''), 'Video.m3u');
});
test('openable aceita http(s) e recusa usuário:senha no host e outros esquemas', () => {
  assert.equal(openable('http://a.test:8080/movie/u/p/1.mp4'), true);
  assert.equal(openable('http://u:p@a.test/x'), false); assert.equal(openable('javascript:alert(1)'), false); assert.equal(openable(''), false);
});
