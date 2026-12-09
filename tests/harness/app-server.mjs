// Serve o site (pasta APP_DIR) e roda o functions/proxy.js REAL em /proxy (igual ao Worker, só que em Node).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
const DIR = process.env.APP_DIR, PORT = +process.env.APP_PORT || 18080;
const { onRequest } = await import(path.join(DIR, 'functions/proxy.js'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
http.createServer(async (q, r) => {
  const u = new URL(q.url, `http://${q.headers.host}`);
  if (u.pathname === '/proxy') {
    const ac = new AbortController(); r.on('close', () => ac.abort());
    const req = new Request(u.href, { method: q.method, headers: q.headers, signal: ac.signal });
    const res = await onRequest({ request: req, env: { ASC_ALLOW_PRIVATE: '1' } });
    r.writeHead(res.status, Object.fromEntries(res.headers));
    if (!res.body) return r.end();
    const s = Readable.fromWeb(res.body); s.on('error', () => r.destroy()); return s.pipe(r);
  }
  let f = path.join(DIR, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!f.startsWith(DIR) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end('nf'); }
  r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); r.setHeader('cache-control', 'no-store');
  fs.createReadStream(f).pipe(r);
}).listen(PORT, '127.0.0.1', () => console.log('app', DIR, PORT));
