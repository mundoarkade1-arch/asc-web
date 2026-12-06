/* Proxy do ASC Player (Cloudflare Pages Functions → rota /proxy?u=<url>).
   Permite que o site em https acesse servidores IPTV em http e sem CORS.
   Segurança: só GET/HEAD; só chamadas do próprio site (Sec-Fetch-Site); sem user:senha na URL;
   bloqueia hosts locais/privados; não repassa cookies; respostas não-mídia saem como text/plain com CSP sandbox.
   Playlists HLS (.m3u8) têm os links reescritos para continuarem passando pelo proxy. Redirecionamentos voltam ao proxy. */

const SEC = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; sandbox",
};
const reply = (body, status, extra = {}) => new Response(body, { status, headers: { ...SEC, 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8', ...(status >= 400 ? { 'x-asc-error': '1' } : {}), ...extra } });   // x-asc-error: erro do próprio proxy (não do servidor IPTV)
const MEDIA_EXT = /\.(ts|m4s|mp4|m4v|mkv|avi|mov|webm|aac|mp3|m4a|flv|mpe?g|3gp|wmv|ogg|opus)$/i;
const MEDIA_CT = /^(video|audio)\/|^(application|binary)\/octet-stream$|^application\/(mp4|mpegurl|x-mpegurl|x-matroska)$/;
const VLC_UA = 'VLC/3.0.21 LibVLC/3.0.21';
const RETRY_UA = new Set([401, 403, 461]);
const wrap = (u) => '/proxy?u=' + encodeURIComponent(u);

export function blockedHost(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || /\.(localhost|local|internal|lan)$/.test(h)) return true;
  if (h.includes(':')) return h === '::1' || h === '::' || /^(f[cd]|fe80|::ffff:)/.test(h);
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const a = +m[1], b = +m[2];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Reescreve uma playlist HLS para que variantes, segmentos e chaves passem pelo proxy. */
export function rewriteHls(text, base) {
  const w = (u) => { try { return wrap(new URL(u, base).href); } catch { return u; } };
  return text.split(/\r?\n/).map((l) => {
    const t = l.trim();
    if (!t) return l;
    return t.startsWith('#') ? l.replace(/URI="([^"]+)"/g, (_, u) => `URI="${w(u)}"`) : w(t);
  }).join('\n');
}

export async function onRequest({ request, env }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply('Método não permitido', 405, { allow: 'GET, HEAD' });
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return reply('Acesso negado', 403);
  let target;
  try { target = new URL(new URL(request.url).searchParams.get('u')); } catch { return reply('Endereço inválido', 400); }
  if (!/^https?:$/.test(target.protocol) || target.username || target.password) return reply('Endereço inválido', 400);
  if (blockedHost(target.hostname) && !env?.ASC_ALLOW_PRIVATE) return reply('Endereço não permitido', 403);

  const headers = new Headers();
  for (const k of ['range', 'user-agent', 'accept', 'accept-language']) { const v = request.headers.get(k); if (v) headers.set(k, v); }
  const dest0 = request.headers.get('sec-fetch-dest');
  const go = (h) => fetch(target.href, { method: request.method, headers: h, redirect: 'manual', ...(dest0 === 'image' ? { cf: { cacheEverything: true, cacheTtl: 86400 } } : {}) });   // capas/logos ficam em cache do Cloudflare
  let up;
  try { up = await go(headers); } catch { return reply('Servidor de origem indisponível', 502); }
  /* Muitos painéis IPTV recusam (401/403/461) quem não se identifica como player. Uma única segunda tentativa como VLC;
     se também falhar, vale a resposta original. */
  if (RETRY_UA.has(up.status) && !/vlc/i.test(headers.get('user-agent') || '')) {
    const h2 = new Headers(headers); h2.set('user-agent', VLC_UA);
    try {
      const r2 = await go(h2);
      if (r2.status < 400) { try { await up.body?.cancel(); } catch { /* ok */ } up = r2; } else { try { await r2.body?.cancel(); } catch { /* ok */ } }
    } catch { /* fica com a resposta original */ }
  }

  const loc = up.headers.get('location');
  if (up.status >= 300 && up.status < 400 && loc) {
    try { return reply(null, 302, { location: wrap(new URL(loc, target).href) }); } catch { return reply('Redirecionamento inválido', 502); }
  }

  const ct = (up.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const len = Number(up.headers.get('content-length') || 0);
  const out = {};
  for (const k of ['content-range', 'accept-ranges']) { const v = up.headers.get(k); if (v) out[k] = v; }

  if ((/mpegurl/.test(ct) || ct === 'text/plain' || /\.m3u8$/i.test(target.pathname)) && up.status === 200 && len < 5e6) {
    /* Playlist pequena (HLS): lê com limite de 5 MB. Se passar disso (lista IPTV enorme, ou tamanho desconhecido),
       segue em streaming sem juntar tudo na memória do Worker. */
    const rd = up.body.getReader(), parts = [];
    let size = 0, finished = false;
    while (size <= 5e6) {
      const { done, value } = await rd.read();
      if (done) { finished = true; break; }
      parts.push(value); size += value.byteLength;
    }
    if (finished) {
      const text = new TextDecoder().decode(await new Blob(parts).arrayBuffer());
      const hls = text.startsWith('#EXTM3U') && text.includes('#EXT-X-');
      return reply(request.method === 'HEAD' ? null : hls ? rewriteHls(text, target) : text, 200, { 'content-type': hls ? 'application/vnd.apple.mpegurl' : 'text/plain; charset=utf-8' });
    }
    const body = new ReadableStream({
      start(c) { for (const p of parts) c.enqueue(p); },
      async pull(c) { const { done, value } = await rd.read(); done ? c.close() : c.enqueue(value); },
      cancel() { return rd.cancel(); },
    });
    const raw = MEDIA_CT.test(ct) || MEDIA_EXT.test(target.pathname) || request.headers.get('sec-fetch-dest') === 'video';
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers: { ...SEC, 'content-type': raw ? 'application/octet-stream' : 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const dest = request.headers.get('sec-fetch-dest');
  const media = MEDIA_CT.test(ct) || MEDIA_EXT.test(target.pathname) || dest === 'video' || dest === 'audio';   // servidores IPTV mandam tipos errados
  const img = /^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon)$/.test(ct);
  if (len && !up.headers.get('content-encoding')) out['content-length'] = String(len);   // com compressão o tamanho muda
  const type = media ? (/^(video|audio)\//.test(ct) ? ct : 'application/octet-stream') : img ? ct : 'text/plain; charset=utf-8';
  return new Response(request.method === 'HEAD' ? null : up.body, {
    status: up.status,
    headers: { ...SEC, ...out, 'content-type': type, 'cache-control': img && up.status === 200 ? 'public, max-age=86400' : 'no-store' },
  });
}
