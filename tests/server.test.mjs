import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

test('server.mjs serve o site e esconde arquivos internos', async () => {
  const port = 18700 + (process.pid % 200);
  const p = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((ok) => p.stdout.once('data', ok));
    const get = (path) => fetch(`http://127.0.0.1:${port}${path}`).then((r) => r.status);
    assert.equal(await get('/'), 200);
    assert.equal(await get('/assets/js/app.js'), 200);
    for (const x of ['/server.mjs', '/package.json', '/functions/proxy.js', '/tests/proxy.test.mjs', '/%2e%2e/etc/passwd']) assert.equal(await get(x), 404, x);
  } finally { p.kill(); }
});
