// Rodar: node --test tests/settings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitize, cfg, setCfg, DEFAULTS, upsert, rename, remove, sessOf, activeRef, hostOf, entryOf } from '../assets/js/settings.js';
import { holdTarget, holdStep } from '../assets/js/player.js';

const X1 = { mode: 'x', base: 'http://a.test:8080', u: 'u1', p: 'p1' }, X2 = { mode: 'x', base: 'http://b.test', u: 'u2', p: 'p2' };

test('sanitize: valor estranho volta ao padrão', () => {
  assert.deepEqual(sanitize(null), DEFAULTS);
  assert.deepEqual(sanitize({ buf: 'toString', fmt: 'x', dbg: 1, lite: 'sim' }), DEFAULTS);
  assert.deepEqual(sanitize({ buf: 'safe', fmt: 'ts', dbg: true, lite: true }), { buf: 'safe', fmt: 'ts', dbg: true, lite: true });
});
test('cfg/setCfg: grava, mescla e sobrevive a armazenamento quebrado', () => {
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  assert.deepEqual(cfg(), DEFAULTS);
  setCfg({ buf: 'low' }); setCfg({ dbg: true });
  assert.deepEqual(cfg(), { ...DEFAULTS, buf: 'low', dbg: true });
  mem.asc_cfg = '{lixo'; assert.deepEqual(cfg(), DEFAULTS);
  globalThis.localStorage = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); } };
  setCfg({ buf: 'safe' }); assert.equal(cfg().buf, 'safe');   // vale até recarregar
  delete globalThis.localStorage;
});
test('listas: mesma conta atualiza no lugar; nova vai para o fim; id estável', () => {
  let r = upsert([], X1); assert.equal(r.entry.name, 'a.test:8080'); const id1 = r.entry.id;
  r = upsert(r.lists, X2, { name: '  Bludx  ' }); assert.deepEqual(r.lists.map((l) => l.name), ['a.test:8080', 'Bludx']);
  const r2 = upsert(r.lists, { ...X1, p: 'nova' }); assert.equal(r2.lists.length, 2); assert.equal(r2.lists[0].id, id1); assert.equal(r2.lists[0].p, 'nova'); assert.equal(r2.lists[0].name, 'a.test:8080');
});
test('listas: renomear (vazio ignora, limita 40), remover, sessão e referência', () => {
  const { lists } = upsert([], X1), id = lists[0].id;
  assert.equal(rename(lists, id, '   ')[0].name, 'a.test:8080');
  assert.equal(rename(lists, id, 'x'.repeat(80))[0].name.length, 40);
  assert.deepEqual(remove(lists, id), []);
  assert.deepEqual(sessOf(lists[0]), { id, ...X1 });
  const m = entryOf({ mode: 'm', items: [1, 2, 3] }, 'abc'); assert.deepEqual(m, { id: 'abc', mode: 'm', name: 'Lista M3U', n: 3 });
  assert.deepEqual(activeRef({ id: 'abc', mode: 'm', items: [1] }), { id: 'abc', mode: 'm' });   // M3U não duplica os itens na sessão
  assert.equal(hostOf('lixo'), 'lixo');
});
test('estoque de segurança: alvos e decisão de soltar', () => {
  assert.deepEqual(['low', 'balanced', 'safe', 'zzz'].map((b) => holdTarget(b)), [0, 3, 8, 0]);
  assert.equal(holdTarget('balanced', true), 5); assert.equal(holdTarget('low', true), 0);
  assert.equal(holdStep({ a: 3, target: 3, waited: 100, idle: 0 }), 'go');
  assert.equal(holdStep({ a: 1, target: 3, waited: 2000, idle: 200 }), 'wait');
  assert.equal(holdStep({ a: 1, target: 3, waited: 8000, idle: 200 }), 'go');   // rede abaixo do tempo real: não espera para sempre
  assert.equal(holdStep({ a: 0, target: 8, waited: 5000, idle: 4000 }), 'go');   // nada chegando: deixa o vigia agir
  assert.equal(holdStep({ a: 1, target: 8, waited: 14999, idle: 0 }), 'wait'); assert.equal(holdStep({ a: 1, target: 8, waited: 15000, idle: 0 }), 'go');
});
