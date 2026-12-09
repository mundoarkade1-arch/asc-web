// Rodar: node --test tests/ping.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/proxy.js';

test('ping: responde JSON com a versão do proxy (só do próprio site)', async () => {
  const mk = (site) => new Request('https://site.test/proxy?ping=1', { headers: site ? { 'sec-fetch-site': site } : {} });
  const r = await onRequest({ request: mk('same-origin'), env: {} });
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /json/);
  const j = await r.json(); assert.equal(j.ok, true); assert.ok(j.v);
  assert.equal((await onRequest({ request: mk('cross-site'), env: {} })).status, 403);
});
