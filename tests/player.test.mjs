// Rodar: node --test tests/player.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, bufRate } from '../assets/js/player.js';
import { viaProxy, tagProxy, newToken } from '../assets/js/proxy.js';
import { isLoop, isAdult } from '../assets/js/cats.js';

const X = 'http://srv.test:8080/live/user/pass/123.m3u8';
test('canal Xtream normal: .m3u8 primeiro, .ts de reserva', () => {
  assert.deepEqual(plan(X, 'live').map((s) => s.m), ['hls', 'ts']);
  assert.equal(plan(X, 'live')[1].url, 'http://srv.test:8080/live/user/pass/123.ts');
});
test('canal lento (24 h / adulto): .ts primeiro, depois .m3u8', () => {
  const p = plan(X, 'live', { slow: true });
  assert.deepEqual(p.map((s) => s.m), ['ts', 'hls']); assert.ok(p[0].url.endsWith('/123.ts') && p[1].url.endsWith('/123.m3u8'));
});
test('formato que já abriu naquele canal vem primeiro', () => {
  assert.equal(plan(X, 'live', { pref: 'ts' })[0].m, 'ts'); assert.equal(plan(X, 'live', { slow: true, pref: 'm3u8' })[0].m, 'hls');
});
test('filmes e séries: direto no <video>; lista M3U: conforme a extensão', () => {
  assert.deepEqual(plan('http://s/movie/u/p/9.mp4', 'movie').map((s) => !!s.raw), [false, true]);   // proxy primeiro, depois o navegador direto
  assert.deepEqual(plan('http://s/series/u/p/9.mkv', 'series').map((s) => !!s.raw), [false, true]);
  assert.deepEqual(plan('http://s/movie/u/p/9.mp4', 'movie', { pref: 'raw' }).map((s) => !!s.raw), [true, false]);   // o que já funcionou neste servidor vai primeiro
  assert.deepEqual(plan('https://s/movie/u/p/9.mp4', 'movie').map((s) => !!s.raw), [false]);   // https já vai direto: sem forma extra
  assert.deepEqual(plan('http://s/a/b.ts', 'live').map((s) => s.m), ['ts', 'hls']);
  assert.deepEqual(plan('http://s/a/b', 'live').map((s) => s.m), ['ts', 'hls']);
  assert.deepEqual(plan('http://s/a/b', 'movie').map((s) => s.m), ['direct', 'ts', 'hls']);
});
test('detecta canal 24 h e adulto pelo nome ou categoria', () => {
  for (const [n, c] of [['Filmes Ação', 'Canais | 24 Horas'], ['Desenhos 24h', 'Infantil'], ['Playboy TV', 'Canais'], ['Canal X', 'Adultos +18'], ['Maratona Friends', ''], ['Cinema 24/7', '']]) assert.ok(isLoop(n, c), n + '|' + c);
  for (const [n, c] of [['Globo SP', 'Canais | Abertos'], ['ESPN 2', 'Esportes'], ['Cartoon Network', 'Infantil'], ['Telecine Premium', 'Filmes']]) assert.ok(!isLoop(n, c), n + '|' + c);
  assert.ok(isAdult('Canais | Adultos')); assert.ok(!isAdult('Notícias'));
});
test('token do canal: só em servidor http (proxy); sempre crescente; trechos HLS ganham o número', () => {
  const a = newToken(), b = newToken(); assert.notEqual(a, b); assert.ok(Number(b.split('.')[1]) > Number(a.split('.')[1]));
  assert.equal(viaProxy('https://x/a.m3u8', { c: a }), 'https://x/a.m3u8');
  assert.equal(viaProxy('http://x/a.ts', { c: 's.1', s: true }), '/proxy?u=' + encodeURIComponent('http://x/a.ts') + '&s=1&c=s.1');
  assert.equal(tagProxy('/proxy?u=abc', { c: 's.1' }), '/proxy?u=abc&c=s.1'); assert.equal(tagProxy('/proxy?u=abc&c=s.0', { c: 's.1' }), '/proxy?u=abc&c=s.0'); assert.equal(tagProxy('https://x/y', { c: 's.1' }), 'https://x/y');
});
test('estabilizador: toca mais devagar quando o estoque está baixo', () => {
  assert.equal(bufRate(1, 4), 0.92); assert.equal(bufRate(3, 4), 0.97); assert.equal(bufRate(6, 4), 1); assert.equal(bufRate(30, 4, true), 1.05); assert.equal(bufRate(30, 4, false), 1);
});
