/* Proxy do ASC Player (rota /proxy?u=<url>, rodado por server.mjs).
   Permite que o site em https acesse servidores IPTV em http e sem CORS.
   Segurança: só GET/HEAD; só chamadas do próprio site (Sec-Fetch-Site); sem user:senha na URL;
   bloqueia hosts locais/privados (a cada redirecionamento também); não repassa cookies;
   respostas não-mídia saem como text/plain com CSP sandbox.
   Playlists HLS (.m3u8) têm os links reescritos para continuarem passando pelo proxy.

   Lógica trazida do ASC DESK (lib/proxy.js), que resolveu canais 24 h / adultos travando e o erro depois de 2-3 trocas de canal:
   • UM CANAL POR VEZ (c=<sessão>.<número>): todo pedido de vídeo leva o número do canal aberto, sempre crescente. Quando chega um
     número maior, TUDO o que ainda estava aberto do canal anterior é cancelado na hora. Servidores IPTV com 1 ou 2 conexões por login
     recusavam o canal novo (erro 403/limite de telas) porque o canal velho continuava pendurado. Pedido com número MENOR (atrasado,
     de um canal já trocado) é recusado sem sair para a internet. A sessão (sessão = aba do navegador) isola um usuário do outro.
   • CANAL LENTO (s=1): canais 24 h / adultos rodam numa fila de arquivos em loop e muitos servidores só montam a fila no 1º pedido.
     Para eles o proxy espera mais (20 s) e repete uma vez se o servidor não responder.
   • REDIRECIONAMENTO INTERNO: o proxy segue os redirecionamentos do provedor (até 6), mantendo Range, e revalida o host a cada passo.
   • TRECHOS HLS COM REPETIÇÃO: o trecho inteiro é baixado aqui; se a conexão cair no meio, repete (até 3 vezes) sem o player perceber.
   • Se o cliente fecha o canal (ou troca), o pedido ao provedor é cancelado junto, para o provedor liberar a tela logo.
   • FILME/SÉRIE (v=1): pede como player (Accept genérico, sem Accept-Language) e, se o provedor recusar (401/403/461), tenta como VLC e depois
     sem o cabeçalho Range. Toda resposta de vídeo diz, em x-asc-final / x-asc-hops / x-asc-ua, qual servidor respondeu e o que foi preciso
     (o site usa isso para explicar o motivo real quando algo é recusado). */

const SEC = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; sandbox",
};
/* x-asc-error: erro do próprio proxy (não do servidor IPTV). x-asc-why: motivo curto (timeout, net, stale, body, redirects, blocked). */
export const PROXY_VERSION = '2';
const reply = (body, status, extra = {}) => new Response(body, { status, headers: { ...SEC, 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8', ...(status >= 400 ? { 'x-asc-error': '1' } : {}), ...extra } });
const MEDIA_EXT = /\.(ts|m4s|mp4|m4v|mkv|avi|mov|webm|aac|mp3|m4a|flv|mpe?g|3gp|wmv|ogg|opus)$/i;
/* Capas: provedores mandam o tipo da imagem errado (jpg, pjpeg, x-png, ico) ou genérico (octet-stream, text/plain). Aceita todos os formatos que o navegador desenha. */
const IMG_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon' };
const IMG_CT = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/x-png': 'image/png', 'image/x-ms-bmp': 'image/bmp', 'image/vnd.microsoft.icon': 'image/x-icon' };
const MEDIA_CT = /^(video|audio)\/|^(application|binary)\/octet-stream$|^application\/(mp4|mpegurl|x-mpegurl|x-matroska)$/;
const VLC_UA = 'VLC/3.0.21 LibVLC/3.0.21';
const RETRY_UA = new Set([401, 403, 461]);
const refusedFor = (st, o) => RETRY_UA.has(st) || (!!o.vod && st === 404);   // filme/série: alguns painéis respondem 404 (em vez de 403) a quem não parece player ou vem de proxy
const START_RETRY = new Set([404, 502, 503, 504]);   // canal 24 h / adulto ainda ligando no provedor (ou conexão anterior ainda sendo solta)
const wrap = (u) => '/proxy?u=' + encodeURIComponent(u);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HEADER_MS = 15000;      // espera pela resposta do servidor (pedidos de vídeo)
const SLOW_MS = 20000;        // canal 24 h / adulto
const SEG_MAX = 12 * 1024 * 1024;   // trecho inteiro baixado aqui (com repetição) até 12 MB
const MAX_HOPS = 6;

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

/* ---------- Um canal por vez ----------
   Estado na memória do Worker, uma entrada por sessão (aba). Melhor esforço: se o Cloudflare atender o mesmo usuário em outra
   instância, o cancelamento ainda acontece pelo fechamento da conexão do navegador (request.signal). */
const GATES = new Map();
const GATE_TTL = 60 * 60 * 1000;
const TOKEN = /^([a-z0-9]{6,40})\.(\d{1,15})$/i;
function anySignal(list) {
  const s = list.filter(Boolean);
  if (s.length < 2) return s[0];
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(s);
  const c = new AbortController();
  for (const x of s) { if (x.aborted) { c.abort(); break; } x.addEventListener('abort', () => c.abort(), { once: true }); }
  return c.signal;
}
/** Registra o pedido no "um canal por vez". Devolve { signal } (cancela quando o canal for trocado ou o navegador sair) ou { stale: true }. */
export function gate(token, own) {
  const m = TOKEN.exec(token || '');
  if (!m) return { signal: own };
  const sid = m[1].toLowerCase(), n = Number(m[2]), now = Date.now();
  let g = GATES.get(sid);
  if (!g) {
    if (GATES.size >= 2000) for (const [k, v] of GATES) if (now - v.at > GATE_TTL || GATES.size > 1500) GATES.delete(k);
    g = { tok: 0, ac: new AbortController(), at: now }; GATES.set(sid, g);
  }
  g.at = now;
  if (n < g.tok) return { stale: true };
  if (n > g.tok) { g.tok = n; try { g.ac.abort(); } catch { /* ok */ } g.ac = new AbortController(); }
  return { signal: anySignal([own, g.ac.signal]) };
}

/* ---------- Conexão com o provedor ---------- */
const drop = (r) => { try { r?.body?.cancel(); } catch { /* ok */ } };
/** Um pedido ao provedor. `ms` limita só a espera pelos cabeçalhos; depois disso o fluxo segue e só cancela se o canal for trocado. */
async function once(url, headers, o) {
  const ac = new AbortController();
  let timedOut = false;
  if (o.signal) { if (o.signal.aborted) throw Object.assign(new Error('aborted'), { kind: 'aborted' }); o.signal.addEventListener('abort', () => ac.abort(), { once: true }); }
  const t = o.ms ? setTimeout(() => { timedOut = true; ac.abort(); }, o.ms) : 0;
  try {
    return await fetch(url.href, { method: o.method, headers, redirect: 'manual', signal: ac.signal, ...(o.image ? { cf: { cacheEverything: true, cacheTtl: 86400 } } : {}) });
  } catch {
    const kind = timedOut ? 'timeout' : o.signal?.aborted ? 'aborted' : 'net';
    throw Object.assign(new Error(kind), { kind });
  } finally { clearTimeout(t); }
}
/** `once` com as repetições que o DESK faz: canal lento repete 1 vez se o servidor não responde a tempo; falha de rede repete até 2 vezes. */
async function attempt(url, headers, o) {
  let slowRetry = !!o.slow, netRetry = o.timed ? 2 : 0;
  for (;;) {
    try { return await once(url, headers, o); } catch (e) {
      if (e.kind === 'aborted') throw e;
      if (e.kind === 'timeout' && slowRetry) { slowRetry = false; continue; }
      if (e.kind === 'net' && netRetry > 0) { netRetry--; await sleep(250 * (3 - netRetry)); continue; }
      throw e;
    }
  }
}
/* ---------- Pedido "cru" (só filme/série em http://) ----------
   O fetch() do Cloudflare acrescenta cabeçalhos próprios (cf-connecting-ip, x-forwarded-for, cdn-loop, cf-ray…). Alguns servidores de filmes
   tratam isso como proxy e respondem 403. Aqui o pedido sai por conexão direta, só com o essencial (igual a um player): Host, User-Agent, Accept e Range.
   Só é usado depois que o pedido normal foi recusado (401/403/461). O endereço já passou pela checagem de hosts bloqueados. */
const RAW_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'proxy-connection']);
/** Lê o início de uma resposta HTTP/1.x (status + cabeçalhos). Devolve { status, headers, rest } ou null se ainda faltam bytes. */
export function parseHead(buf) {
  let end = -1;
  for (let i = 0; i + 3 < buf.length; i++) if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) { end = i; break; }
  if (end < 0) return null;
  const lines = new TextDecoder('latin1').decode(buf.subarray(0, end)).split('\r\n');
  const m = /^HTTP\/1\.[01] (\d{3})/.exec(lines[0]);
  if (!m) return { bad: true };
  const headers = new Headers();
  for (const l of lines.slice(1)) {
    const i = l.indexOf(':'); if (i < 1) continue;
    const k = l.slice(0, i).trim().toLowerCase();
    if (RAW_HOP.has(k)) continue;
    try { headers.append(k, l.slice(i + 1).trim()); } catch { /* cabeçalho inválido: ignora */ }
  }
  return { status: +m[1], headers, rest: buf.subarray(end + 4) };
}
async function rawOpen(url, headers, o) {
  const fail = (kind) => Object.assign(new Error(kind), { kind });
  const port = Number(url.port) || 80;
  if (url.protocol !== 'http:' || port < 1 || port > 65535) throw fail('net');
  const { connect } = await import('cloudflare:sockets');
  const sock = connect({ hostname: url.hostname.replace(/^\[|\]$/g, ''), port });
  const kill = () => { try { sock.close(); } catch { /* ok */ } };
  if (o.signal) { if (o.signal.aborted) { kill(); throw fail('aborted'); } o.signal.addEventListener('abort', kill, { once: true }); }
  const rg = headers.get('range');
  const req = `${o.method === 'HEAD' ? 'HEAD' : 'GET'} ${url.pathname}${url.search} HTTP/1.0\r\nHost: ${url.host}\r\nUser-Agent: ${VLC_UA}\r\nAccept: */*\r\n${rg && /^bytes=\d*-\d*$/.test(rg) ? `Range: ${rg}\r\n` : ''}Connection: close\r\n\r\n`;
  let timedOut = false;
  const t = setTimeout(() => { timedOut = true; kill(); }, o.ms || HEADER_MS);
  let rd, head = null, buf = new Uint8Array(0);
  try {
    const w = sock.writable.getWriter(); await w.write(new TextEncoder().encode(req)); w.releaseLock();
    rd = sock.readable.getReader();
    while (!head) {
      const { done, value } = await rd.read();
      if (done) break;
      const b = new Uint8Array(buf.length + value.length); b.set(buf); b.set(value, buf.length); buf = b;
      if (buf.length > 65536) break;
      head = parseHead(buf);
    }
  } catch { /* cai no erro abaixo */ } finally { clearTimeout(t); }
  if (!head || head.bad || head.status < 200 || head.status > 599) { kill(); throw fail(timedOut ? 'timeout' : o.signal?.aborted ? 'aborted' : 'net'); }
  const nobody = o.method === 'HEAD' || head.status === 204 || head.status === 304;
  if (nobody) kill();
  const body = nobody ? null : new ReadableStream({
    start(c) { if (head.rest.length) c.enqueue(head.rest); },
    async pull(c) { try { const { done, value } = await rd.read(); done ? c.close() : c.enqueue(value); } catch (e) { c.error(e); } },
    cancel() { kill(); },
  });
  return new Response(body, { status: head.status, headers: head.headers });
}
/** Abre o endereço seguindo redirecionamentos (até 6). Muitos painéis IPTV recusam (401/403/461) quem não se identifica como player:
 *  uma segunda tentativa como VLC; se também falhar, vale a resposta original. Devolve { res, url } ou { err, why }. */
async function open(first, headers, o, env) {
  let url = first, via = '';
  const trace = [];   // servidor:status de cada salto (sem caminho, usuário ou senha)
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return { err: 400, why: 'url' };
    if (blockedHost(url.hostname) && !env?.ASC_ALLOW_PRIVATE) return { err: 403, why: 'blocked' };
    if (!env?.ASC_ALLOW_PRIVATE && await env?.guard?.(url.hostname)) return { err: 403, why: 'blocked' };   // nome que aponta para endereço interno
    let res;
    try {
      res = await attempt(url, headers, o);
      /* Canal lento (24 h / adulto), pedido do endereço do canal (f=1): muitos provedores só ligam o canal no 1º pedido e respondem 404/5xx por alguns segundos
         (ou enquanto soltam a conexão do canal anterior). Espera e repete até 2 vezes aqui dentro, sem o player derrubar e reabrir tudo. Trechos HLS (sem f=1) não repetem. */
      for (let k = 0; o.slow && o.first && START_RETRY.has(res.status) && k < 2; k++) {
        drop(res);
        await sleep((Number(env?.ASC_START_RETRY_MS) || 1000) * (k + 1));
        if (o.signal?.aborted) throw Object.assign(new Error('aborted'), { kind: 'aborted' });
        res = await attempt(url, headers, o);
      }
      if (refusedFor(res.status, o) && !/vlc/i.test(headers.get('user-agent') || '')) {
        const h2 = new Headers(headers); h2.set('user-agent', VLC_UA);
        try {
          const r2 = await attempt(url, h2, o);
          if (r2.status < 400) { drop(res); res = r2; via = 'vlc'; } else drop(r2);
        } catch (e) { if (e.kind === 'aborted') { drop(res); throw e; } /* fica com a resposta original */ }
      }
      /* Filme: alguns servidores recusam o Range de abertura (bytes=0-) mas entregam o arquivo sem ele. */
      if (refusedFor(res.status, o) && o.vod && headers.has('range')) {
        const h3 = new Headers(headers); h3.delete('range');
        try {
          const r3 = await attempt(url, h3, o);
          if (r3.status < 400) { drop(res); res = r3; via = 'norange'; } else drop(r3);
        } catch (e) { if (e.kind === 'aborted') { drop(res); throw e; } }
      }
      /* Filme: por último, o pedido cru (sem os cabeçalhos do Cloudflare). */
      if (refusedFor(res.status, o) && o.vod && url.protocol === 'http:') {
        try {
          const r4 = await rawOpen(url, headers, o);
          if (r4.status < 400) { drop(res); res = r4; via = 'raw'; } else drop(r4);
        } catch (e) { if (e.kind === 'aborted') { drop(res); throw e; } }
      }
    } catch (e) {
      return e.kind === 'timeout' ? { err: 504, why: 'timeout', trace } : e.kind === 'aborted' ? { err: 499, why: 'aborted', trace } : { err: 502, why: 'net', trace };
    }
    trace.push(`${url.host}:${res.status}${via && !trace.length ? '/' + via : ''}`);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && res.status !== 304 && loc) {
      drop(res);
      try { url = new URL(loc, url); } catch { return { err: 502, why: 'redirect' }; }
      continue;
    }
    return { res, url, hops: hop, via, trace };
  }
  return { err: 502, why: 'redirects', trace };
}
/* Diagnóstico para o site (sem usuário/senha: só o servidor, quantos redirecionamentos e se foi preciso trocar de identificação). */
const diag = (r, env) => (!env?.ASC_DEBUG ? {} : { 'x-asc-final': r.url.host, 'x-asc-hops': String(r.hops), ...(r.via ? { 'x-asc-ua': r.via } : {}), ...(r.trace?.length ? { 'x-asc-trace': r.trace.join('>').slice(0, 300) } : {}) });   // só com ASC_DEBUG: por padrão o navegador não recebe o servidor do provedor
const failReply = (r) => reply(r.err === 403 ? 'Endereço não permitido' : r.err === 400 ? 'Endereço inválido' : r.err === 504 ? 'O servidor do canal não respondeu a tempo' : r.err === 499 ? 'Cancelado' : 'Servidor de origem indisponível', r.err, { 'x-asc-why': r.why, ...(r.trace?.length ? { 'x-asc-trace': r.trace.join('>').slice(0, 300) } : {}) });
/* Registro (Workers Logs): só falhas e a abertura de canal/filme, sem usuário, senha nem caminho. Serve para ver, depois, o que o provedor respondeu ao Cloudflare. */
function note(request, o, q, r, t0) {
  if (!(r.err || r.res.status >= 400 || o.vod || o.first)) return;
  try {
    console.log(JSON.stringify({ px: 1, kind: o.vod ? 'vod' : o.first ? 'live' : 'seg', st: r.err || r.res.status, why: r.why || '', via: r.via || '', hops: r.hops ?? null, trace: (r.trace || []).join('>').slice(0, 300), ms: Date.now() - t0, colo: request.cf?.colo || '', range: request.headers.has('range') }));
  } catch { /* log nunca derruba o pedido */ }
}

/** Lê o corpo inteiro até `ms`. Devolve os bytes, ou null se a conexão caiu antes de completar (tamanho diferente do prometido). */
async function readFull(res, len, ms) {
  const rd = res.body.getReader(), buf = new Uint8Array(len);
  let n = 0, to = 0;
  const kill = new Promise((_, rej) => { to = setTimeout(() => { try { rd.cancel(); } catch { /* ok */ } rej(new Error('slow')); }, ms); });
  try {
    for (;;) {
      const { done, value } = await Promise.race([rd.read(), kill]);
      if (done) break;
      if (n + value.byteLength > len) return null;
      buf.set(value, n); n += value.byteLength;
    }
  } catch { return null; } finally { clearTimeout(to); }
  return n === len ? buf : null;
}

export async function onRequest({ request, env }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply('Método não permitido', 405, { allow: 'GET, HEAD' });
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return reply('Acesso negado', 403);
  const q = new URL(request.url).searchParams;

  /* O player avisa que fechou o canal: cancela tudo o que ainda estiver aberto dele (sem ir ao provedor). */
  if (q.has('release')) { gate(q.get('release'), null); return reply(null, 204); }
  if (q.has('ping')) return reply(JSON.stringify({ ok: true, v: PROXY_VERSION, colo: request.cf?.colo || '', country: request.cf?.country || '' }), 200, { 'content-type': 'application/json' });   // Configurações > Testar proxy

  let target;
  try { target = new URL(q.get('u')); } catch { return reply('Endereço inválido', 400); }
  if (!/^https?:$/.test(target.protocol) || target.username || target.password) return reply('Endereço inválido', 400);
  if (blockedHost(target.hostname) && !env?.ASC_ALLOW_PRIVATE) return reply('Endereço não permitido', 403);

  const g = gate(q.get('c'), request.signal);
  if (g.stale) return reply('Canal antigo', 409, { 'x-asc-why': 'stale' });
  const slow = q.get('s') === '1', vod = q.get('v') === '1', timed = q.has('c') || slow;
  const ms = timed ? Number(env?.ASC_HEADER_MS) || (slow ? SLOW_MS : HEADER_MS) : 0;   // só pedidos de vídeo têm limite de espera (listas grandes podem demorar a começar)

  const headers = new Headers();
  for (const k of ['range', 'user-agent', 'accept', 'accept-language']) { const v = request.headers.get(k); if (v) headers.set(k, v); }
  if (vod) { headers.set('accept', '*/*'); headers.delete('accept-language'); }   // filme: pede como player, sem sinais de navegador
  headers.set('accept-encoding', 'identity');
  const dest = request.headers.get('sec-fetch-dest');
  const o = { method: request.method, signal: g.signal, ms, slow, vod, timed, first: q.get('f') === '1', image: dest === 'image' };

  const t0 = Date.now();
  let opened = await open(target, headers, o, env);
  note(request, o, q, opened, t0);
  if (opened.err) return failReply(opened);
  let up = opened.res, finalUrl = opened.url;

  const ct = (up.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
  const imgExt = IMG_EXT[/\.([a-z0-9]{2,4})$/i.exec(finalUrl.pathname)?.[1]?.toLowerCase()];
  const imgCt = IMG_CT[ct] || (/^image\/(png|jpeg|gif|webp|avif|bmp|x-icon)$/.test(ct) ? ct : dest === 'image' && imgExt && (!ct || /^(application|binary)\/octet-stream$|^text\/plain$/.test(ct)) ? imgExt : '');
  const len = Number(up.headers.get('content-length') || 0);
  const out = diag(opened, env);
  for (const k of ['content-range', 'accept-ranges']) { const v = up.headers.get(k); if (v) out[k] = v; }

  if (!imgCt && (/mpegurl/.test(ct) || ct === 'text/plain' || /\.m3u8$/i.test(finalUrl.pathname)) && up.status === 200 && len < 5e6) {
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
      return reply(request.method === 'HEAD' ? null : hls ? rewriteHls(text, finalUrl) : text, 200, { ...out, 'content-type': hls ? 'application/vnd.apple.mpegurl' : 'text/plain; charset=utf-8' });
    }
    const body = new ReadableStream({
      start(c) { for (const p of parts) c.enqueue(p); },
      async pull(c) { const { done, value } = await rd.read(); done ? c.close() : c.enqueue(value); },
      cancel() { return rd.cancel(); },
    });
    const raw = MEDIA_CT.test(ct) || MEDIA_EXT.test(finalUrl.pathname) || dest === 'video';
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers: { ...SEC, ...out, 'content-type': raw ? 'application/octet-stream' : 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const media = !imgCt && (MEDIA_CT.test(ct) || MEDIA_EXT.test(finalUrl.pathname) || dest === 'video' || dest === 'audio');   // servidores IPTV mandam tipos errados
  const img = !!imgCt;
  const type = media ? (/^(video|audio)\//.test(ct) ? ct : 'application/octet-stream') : img ? imgCt : 'text/plain; charset=utf-8';

  /* Trecho de vídeo (HLS) com tamanho conhecido: baixa inteiro aqui; se a conexão cair no meio, abre de novo (até 3 vezes). */
  if (request.method === 'GET' && up.status === 200 && media && !request.headers.get('range') && dest !== 'video' && dest !== 'audio' && len > 0 && len <= SEG_MAX && !up.headers.get('content-encoding')) {
    for (let a = 0; a < 3; a++) {
      const got = await readFull(up, len, 25000);
      if (got) return new Response(got, { status: 200, headers: { ...SEC, ...diag(opened, env), 'content-type': type, 'content-length': String(len), 'cache-control': 'no-store' } });
      if (g.signal?.aborted || a === 2) break;
      await sleep(200 * (a + 1));
      opened = await open(target, headers, o, env);
      if (opened.err) return failReply(opened);
      up = opened.res;
      if (up.status !== 200) return new Response(request.method === 'HEAD' ? null : up.body, { status: up.status, headers: { ...SEC, ...diag(opened, env), 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    }
    return reply('Trecho incompleto', 502, { 'x-asc-why': 'body' });
  }

  if (len && !up.headers.get('content-encoding')) out['content-length'] = String(len);   // com compressão o tamanho muda
  return new Response(request.method === 'HEAD' ? null : up.body, {
    status: up.status,
    headers: { ...SEC, ...out, 'content-type': type, 'cache-control': img && up.status === 200 ? 'public, max-age=86400' : 'no-store' },
  });
}
