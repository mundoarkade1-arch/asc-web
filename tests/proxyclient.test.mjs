// Rodar: node --test tests/proxyclient.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } };
const { viaProxy, learnProxy, needsProxy, forgetProxy } = await import('../assets/js/proxy.js');

test('http:// sempre vai pelo proxy; https:// vai direto até aprender', () => {
  assert.match(viaProxy('http://a.test/live/u/p/1.ts'), /^\/proxy\?u=http/);
  assert.equal(viaProxy('https://b.test/live/u/p/1.ts'), 'https://b.test/live/u/p/1.ts');
});
test('learnProxy: servidor https sem CORS passa a ir pelo proxy (só ele, e não as imagens)', () => {
  assert.equal(learnProxy('https://b.test:8443/live/u/p/1.ts'), true);
  assert.equal(learnProxy('https://b.test:8443/x'), false);   // já sabia
  assert.match(viaProxy('https://b.test:8443/live/u/p/2.ts'), /^\/proxy\?u=https/);
  assert.equal(viaProxy('https://b.test:8443/logo.png', { img: true }), 'https://b.test:8443/logo.png');
  assert.equal(viaProxy('https://outro.test/live/u/p/1.ts'), 'https://outro.test/live/u/p/1.ts');
  assert.equal(learnProxy('http://c.test/x'), false);   // http já vai pelo proxy
  assert.deepEqual(JSON.parse(mem.asc_px), ['b.test:8443']);   // só o endereço do servidor, nunca usuário/senha
});
test('forgetProxy esquece', () => { forgetProxy(); assert.equal(needsProxy('https://b.test:8443/x'), false); assert.equal(mem.asc_px, undefined); });
