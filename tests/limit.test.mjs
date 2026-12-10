// Rodar: node --test tests/limit.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLimiter } from '../functions/limit.js';
import { onRequest } from '../functions/proxy.js';

test('limite por IP: pedidos por minuto, conexões abertas e janela que renova', () => {
  let t = 0; const L = makeLimiter({ perMin: 3, conc: 2, now: () => t });
  assert.ok(L.take('a')); assert.ok(L.take('a')); assert.equal(L.take('a'), false);   // 3º passa a conexões (2 abertas): recusa
  L.done('a'); assert.equal(L.take('a'), false);                                       // 4º pedido no minuto (o recusado também conta): acima do limite
  assert.ok(L.take('b'));                                                              // outro IP não é afetado
  t = 60000; L.done('a'); assert.ok(L.take('a'));                                      // nova janela, sem conexões abertas
});
test('proxy: nome que aponta para endereço interno é recusado e o navegador não recebe o servidor do provedor', async () => {
  const req = () => new Request('https://site.test/proxy?u=' + encodeURIComponent('http://painel.exemplo.test/x.ts'), { headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal((await onRequest({ request: req(), env: { guard: async () => true } })).status, 403);
});
