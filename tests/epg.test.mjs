// Rodar: node --test tests/epg.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamId, listings, around, guide } from '../assets/js/epg.js';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const L = (t, a, b) => ({ title: b64(t), start_timestamp: String(a), stop_timestamp: String(b) });

test('número do canal sai do endereço Xtream; filme e lista M3U não têm', () => {
  assert.equal(streamId('http://s:80/live/user/pass/1234.m3u8'), '1234');
  assert.equal(streamId('http://s/movie/user/pass/55.mp4'), '');
  assert.equal(streamId(''), '');
});
test('lê o guia: título em base64 (com acento), ordenado, ignora linha quebrada', () => {
  const r = { epg_listings: [L('Jornal da Noite', 2000, 3000), L('Novela das Nove ção', 1000, 2000), { title: b64('sem hora') }] };
  const l = listings(r);
  assert.deepEqual(l.map((x) => x.t), ['Novela das Nove ção', 'Jornal da Noite']);
  assert.equal(l[0].a, 1000 * 1000);
  assert.deepEqual(listings(null), []);
});
test('agora e depois', () => {
  const l = listings({ epg_listings: [L('A', 100, 200), L('B', 200, 300)] });
  assert.equal(around(l, 150 * 1000).now.t, 'A'); assert.equal(around(l, 150 * 1000).next.t, 'B');
  assert.equal(around(l, 250 * 1000).next, null);
  assert.deepEqual([around(l, 50 * 1000).now, around(l, 50 * 1000).next.t], [null, 'A']);   // ainda não começou
});
test('consulta cada canal uma vez só (2 min) e erro vira lista vazia', async () => {
  let n = 0;
  const api = { q: async () => { n++; return { epg_listings: [L('X', 1, 2)] }; } };
  const [a, b] = await Promise.all([guide(api, 'u1'), guide(api, 'u1')]);
  assert.equal(n, 1); assert.equal(a[0].t, 'X'); assert.equal(a, b);
  assert.deepEqual(await guide({ q: async () => { throw new Error('x'); } }, 'u2'), []);
});
