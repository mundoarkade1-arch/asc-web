// Rodar: node --test tests/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

const env = { ASSETS: { fetch: async (r) => new Response('asset:' + new URL(r.url).pathname) } };
test('/proxy vai para o proxy (sem cabeçalho do próprio site → 403)', async () => {
  const r = await worker.fetch(new Request('https://s.test/proxy?u=http%3A%2F%2Fexemplo.com'), env);
  assert.equal(r.status, 403);
});
test('demais caminhos vão para os arquivos estáticos', async () => {
  assert.equal(await (await worker.fetch(new Request('https://s.test/'), env)).text(), 'asset:/');
  assert.equal(await (await worker.fetch(new Request('https://s.test/assets/js/app.js'), env)).text(), 'asset:/assets/js/app.js');
});
test('arquivos internos (worker, funções, testes, configuração) dão 404', async () => {
  for (const p of ['/worker.js', '/functions/proxy.js', '/tests/proxy.test.mjs', '/wrangler.jsonc', '/README.md', '/.assetsignore'])
    assert.equal((await worker.fetch(new Request('https://s.test' + p), env)).status, 404, p);
  assert.equal((await worker.fetch(new Request('https://s.test/assets/js/functions.js'), env)).status, 200);
});
