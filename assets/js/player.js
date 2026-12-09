import { viaProxy, newToken, tagProxy, releaseToken } from './proxy.js';
import { cfg, BUF } from './settings.js';
import { createDetector, COMB_ON } from './deint.js';
// hls.js e mpegts.js ficam em assets/vendor (versões fixas, sem CDN) e são carregados só quando preciso.
//
// Lógica trazida do ASC DESK (src/app.js), que resolveu os canais 24 h / adultos travando e o erro depois de 2-3 trocas de canal:
//  • cada canal aberto leva um número (c=) e o proxy cancela tudo do canal anterior (ver functions/proxy.js);
//  • canais 24 h / adultos ("lentos"): abrem pelo .ts primeiro, esperam mais, guardam mais vídeo e lembram qual formato abriu;
//  • canal ao vivo nunca desiste depois que abriu: avisa na tela e reconecta sozinho com espera crescente (2 → 20 s);
//  • vigia: se a imagem para, tenta recuperar (hls.js/mpegts.js) e, se não voltar, reconecta;
//  • estoque de segurança (.ts ao vivo): segura a imagem até juntar alguns segundos à frente, antes de começar e depois de cada parada (ver holdTarget); a velocidade fica sempre 1x.
const LIB = { hls: 'hls.min.js', ts: 'mpegts.js' };
const cache = {};
const load = (name) => (cache[name] ??= new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = new URL('../vendor/' + LIB[name], import.meta.url).href; s.onload = res; s.onerror = () => { delete cache[name]; rej(new Error('lib')); };
  document.head.append(s);
}));
const DIRECT = new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'ogv', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'flv', 'mpg', 'mpeg', 'wmv', '3gp']);
const GAP = 1500;                                  // entre uma forma e outra: o provedor precisa soltar a conexão anterior
const RT = [1500, 3000, 5000, 8000, 12000, 15000];   // espera entre reconexões do canal ao vivo (começa curta: o provedor costuma liberar em poucos segundos)
const XL = /^(https?:\/\/[^/]+\/(?:live\/)?[^/]+\/[^/]+\/)(\d+)(\.m3u8|\.ts)?(\?.*)?$/i;   // painel Xtream: o mesmo canal sai em .m3u8 e .ts

/* Formato que abriu em cada canal (sem usuário/senha: só servidor + número do canal). */
const prefKey = (url) => { const m = XL.exec(url); try { return m ? new URL(url).host + '/' + m[2] : ''; } catch { return ''; } };
function prefGet(url) { try { const k = prefKey(url); return k ? (JSON.parse(localStorage.getItem('asc_fu') || '{}')[k] || '') : ''; } catch { return ''; } }
function prefSet(url, f) {
  try {
    const k = prefKey(url); if (!k) return;
    const o = JSON.parse(localStorage.getItem('asc_fu') || '{}'); if (o[k] === f) return;
    o[k] = f; const ks = Object.keys(o); if (ks.length > 300) delete o[ks[0]];
    localStorage.setItem('asc_fu', JSON.stringify(o));
  } catch { /* sem armazenamento: ok */ }
}

/* Filme/série: o que funcionou neste servidor ('raw' = direto do navegador, 'proxy'). Só o servidor, nunca usuário/senha. */
const vodHost = (url) => { try { return /^http:\/\//i.test(url) ? new URL(url).host : ''; } catch { return ''; } };
function vodGet(url) { try { const k = vodHost(url); return k ? (JSON.parse(localStorage.getItem('asc_vd') || '{}')[k] || '') : ''; } catch { return ''; } }
function vodSet(url, f) {
  try {
    const k = vodHost(url); if (!k) return;
    const o = JSON.parse(localStorage.getItem('asc_vd') || '{}'); if (o[k] === f) return;
    o[k] = f; const ks = Object.keys(o); if (ks.length > 50) delete o[ks[0]];
    localStorage.setItem('asc_vd', JSON.stringify(o));
  } catch { /* sem armazenamento: ok */ }
}

/** Quais formas tentar, em ordem. { m: 'direct' | 'hls' | 'ts', url }.
 *  Canal Xtream ao vivo: .m3u8 e .ts do mesmo canal; canal lento (24 h / adulto) e canal que já abriu em .ts antes começam pelo .ts. */
export function plan(url, kind = 'live', { slow = false, pref = '' } = {}) {
  const live = kind === 'live';
  let path = ''; try { path = new URL(url).pathname.toLowerCase(); } catch { /* ok */ }
  const ext = (path.match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const m = live ? XL.exec(url) : null;
  if (m) {
    const b = m[1] + m[2], q = m[4] || '';
    const hls = { m: 'hls', url: b + '.m3u8' + q }, ts = { m: 'ts', url: b + '.ts' + q };
    const first = pref || (slow ? 'ts' : (m[3] || '.m3u8').slice(1).toLowerCase());
    return first === 'ts' ? [ts, hls] : [hls, ts];
  }
  const tsUrl = url.replace(/\.m3u8?(\?.*)?$/i, '.ts$1');
  if (DIRECT.has(ext)) {
    /* Filme/série em http://: o proxy (Cloudflare) é a 1ª forma; muitos servidores de filmes recusam os IPs do Cloudflare (403), então a 2ª é o próprio navegador pedir
       o arquivo (raw). O navegador só deixa isso se o usuário liberar "Conteúdo não seguro" para o site (ou se o site for http). Quem já funcionou num servidor passa a ser a 1ª. */
    const d = { m: 'direct', url };
    if (live || !/^http:\/\//i.test(url)) return [d];
    const raw = { m: 'direct', url, raw: true };
    return pref === 'raw' ? [raw, d] : [d, raw];
  }
  if (ext === 'm3u8' || ext === 'm3u') return slow ? [{ m: 'ts', url: tsUrl }, { m: 'hls', url }] : [{ m: 'hls', url }, { m: 'ts', url: tsUrl }];
  if (ext === 'ts') return [{ m: 'ts', url }, { m: 'hls', url }];
  return live ? [{ m: 'ts', url }, { m: 'hls', url }] : [{ m: 'direct', url }, { m: 'ts', url }, { m: 'hls', url }];
}

/* Perfil do hls.js para canais lentos: mais paciência com o servidor e com as emendas entre um arquivo e o próximo. */
const HS = { manifestLoadingTimeOut: 24000, manifestLoadingMaxRetry: 1, manifestLoadingRetryDelay: 600,   // o proxy espera até 20 s pelo provedor: o hls.js não pode desistir antes e pedir de novo
  levelLoadingTimeOut: 20000, levelLoadingMaxRetry: 3, levelLoadingRetryDelay: 600,
  fragLoadingTimeOut: 25000, fragLoadingMaxRetry: 6, fragLoadingRetryDelay: 500, fragLoadingMaxRetryTimeout: 8000,
  maxBufferHole: 3, nudgeMaxRetry: 12, maxBufferLength: 30, maxMaxBufferLength: 60, maxBufferSize: 60e6 };
const SYNC = { low: 3, balanced: 4, safe: 6 };   // trechos de folga do hls.js ao vivo, conforme o estoque de segurança
const hlsConfig = (lv, first, slow, c, buf = 'balanced') => ({
  xhrSetup: (x, u) => { x.open('GET', tagProxy(u, { c, s: slow }), true); },   // trechos e chaves também levam o número do canal
  enableWorker: true, lowLatencyMode: false, startFragPrefetch: true, capLevelToPlayerSize: true, testBandwidth: false, progressive: false,
  capLevelOnFPSDrop: true, maxBufferLength: lv ? 15 : 30, maxMaxBufferLength: lv ? 30 : 60, maxBufferSize: lv ? 30e6 : 60e6, backBufferLength: lv ? 5 : 20,
  liveSyncDurationCount: lv ? SYNC[buf] || 4 : 3, liveMaxLatencyDurationCount: lv ? (SYNC[buf] || 4) * 4 : Infinity, maxBufferHole: 1.2, nudgeMaxRetry: 8,
  manifestLoadingTimeOut: first ? 12000 : 15000, manifestLoadingMaxRetry: first ? 1 : 3, manifestLoadingRetryDelay: 600,
  levelLoadingTimeOut: first ? 10000 : 12000, levelLoadingMaxRetry: first ? 2 : 4, levelLoadingRetryDelay: 600,
  fragLoadingTimeOut: first ? 12000 : 20000, fragLoadingMaxRetry: first ? 3 : 6, fragLoadingRetryDelay: 500, fragLoadingMaxRetryTimeout: 8000,
  abrEwmaDefaultEstimate: 3e6, abrBandWidthFactor: 0.8, abrBandWidthUpFactor: 0.6,
  ...(slow ? HS : {}),
});
/* Velocidade do vídeo ao vivo (.ts): sempre 1x. Só acelera 5% se o atraso passar de 20 s (e volta a 1x abaixo de 12 s), para não acumular atraso.
   Antes o site tocava a 0,92x/0,97x quando o estoque ficava baixo: a imagem parecia em câmera lenta e o som "tremia" nos canais 24 h / adultos. Nunca desacelera. */
export const bufRate = (a, cur = 1) => (a > (cur > 1 ? 12 : 20) ? 1.05 : 1);

/* Estoque de segurança (.ts ao vivo): antes de começar, e sempre que a imagem esvazia o estoque, o vídeo fica parado até juntar `alvo` segundos à frente.
   O provedor continua mandando em tempo real enquanto isso, então esperar N segundos cria N segundos de folga contra a oscilação da rede.
   Sem isso o .ts toca colado no ao vivo (estoque ~0) e cada soluço vira uma micro-parada: a imagem "anda em câmera lenta". Custo: o canal fica N s atrás do ao vivo. */
export const holdTarget = (buf, slow = false) => { const s = Object.prototype.hasOwnProperty.call(BUF, buf) ? BUF[buf].sec : 0; return s > 0 && slow ? s + 2 : s; };
/** Chamada a cada 250 ms enquanto segura. a = segundos à frente; waited = ms segurando; idle = ms sem o estoque crescer. */
export function holdStep({ a, target, waited, idle }) {
  if (a >= target) return 'go';                                        // folga formada
  if (waited >= Math.min(15000, target * 2000 + 2000)) return 'go';   // a rede entrega menos que o tempo real: esperar mais não resolve
  if (idle >= 4000) return 'go';                                       // nada chegando: deixa o vigia recuperar
  return 'wait';
}

let R = null, sid = 0, lastProxied = false;   // R = reprodução atual; sid muda a cada stop(): respostas atrasadas de uma tentativa antiga são ignoradas

function teardown(video) {
  if (!R) return;
  if (R.inst) { try { R.inst.destroy(); } catch { /* ok */ } R.inst = null; }
  if (R.onErr) { video.removeEventListener('error', R.onErr); R.onErr = null; }
  try { if (video.playbackRate !== 1) video.playbackRate = 1; } catch { /* ok */ }
}

export function stop(video) {
  sid++;
  if (R) {
    clearInterval(R.wd); clearInterval(R.hd); clearTimeout(R.rt);
    teardown(video);
    for (const [t, f] of R.ls) video.removeEventListener(t, f);
    if (R.wl) removeEventListener('online', R.wl);
    R = null;
  }
  video.removeAttribute('src');
  video.load();
}

/** Esquenta as bibliotecas (hls.js e mpegts.js) com a página parada, para o 1º canal abrir sem esperar o download. */
export function preload() { load('hls').catch(() => {}); load('ts').catch(() => {}); }

/** Números da reprodução atual (painel "i" do player): formato, estoque à frente, velocidade, travadas, reconexões, quadros perdidos. */
export function info(video) {
  if (!R) return null;
  const b = video.buffered, q = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
  let kbps = null; try { const x = R.m === 'ts' && R.inst?.statisticsInfo?.speed; if (x != null && x !== false) kbps = x; else if (R.m === 'hls' && R.inst?.bandwidthEstimate) kbps = R.inst.bandwidthEstimate / 8000; } catch { /* sem a medida */ }
  let mi = null; try { mi = R.m === 'ts' ? R.inst?.mediaInfo : null; } catch { /* sem a medida */ }
  return { vw: video.videoWidth, vh: video.videoHeight, fps: R.fps || 0, codec: mi?.videoCodec ? `${mi.videoCodec}${mi.profile ? ' ' + mi.profile : ''}${mi.level ? ' ' + mi.level : ''}` : '', comb: R.comb == null ? null : R.comb, interlaced: !!R.interlaced, m: R.m + (R.raw ? ' (direto)' : ''), ahead: b.length ? Math.max(0, b.end(b.length - 1) - video.currentTime) : 0, rate: video.playbackRate, stalls: R.stalls, recon: R.recon, dropped: q ? q.droppedVideoFrames : 0, total: q ? q.totalVideoFrames : 0, mbps: kbps == null ? null : kbps * 8 / 1000, target: R.target || 0, hold: !!R.held };
}

/** Avisa o proxy que o canal foi fechado: ele cancela o que ainda estiver aberto, e o provedor libera a tela mais rápido. */
export function release() {
  if (!lastProxied) return;
  lastProxied = false;
  try { fetch(releaseToken(), { keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => {}); } catch { /* ok */ }
}

/** Toca `url`. Tenta, em ordem, as formas que fazem sentido para o endereço; se uma falhar, passa à próxima.
 *  kind: 'live' | 'movie' | 'series'. opts.slow: canal 24 h / adulto. opts.onStatus(texto): avisos como "Reconectando…".
 *  onError(erro) só é chamado se nada abrir (ao vivo: depois de 2 voltas completas sem nunca ter aberto). */
export async function play(video, url, onError, kind = 'live', opts = {}) {
  stop(video);
  const my = sid, live = kind === 'live', slow = live && !!opts.slow, token = newToken();
  lastProxied = /^http:\/\//i.test(url);
  const fmt = cfg().fmt, target = live ? holdTarget(cfg().buf, slow) : 0;
  const steps = plan(url, kind, { slow, pref: live ? (fmt === 'ts' ? 'ts' : fmt === 'm3u8' ? 'm3u8' : prefGet(url)) : vodGet(url) });   // Configurações > formato preferido vence o que ficou lembrado
  const r = R = { fps: 0, comb: null, interlaced: false, t0: Date.now(), tk: 0, qa: null, inst: null, onErr: null, wd: 0, hd: 0, rt: 0, wl: null, ls: [], m: '', done: false, stalls: 0, recon: 0, target, held: false };
  const alive = () => my === sid && R === r && !r.done;
  let shown = false;
  const status = (m) => { if (!alive()) return; shown = !!m; try { opts.onStatus?.(m); } catch { /* ok */ } };
  let i = -1, base = 0, rounds = 0, rtN = 0, okTicks = 0, started = false, everStarted = false, last = null, switched = false;
  let stuck = 0, lastT = -1, rc = 0, de = 0, stallAt = 0, userPaused = false, fellBack = false;
  const stallLog = [];   // quando o .ts parou (para trocar para .m3u8 se travar demais)
  const step = (k) => steps[(base + k) % steps.length];
  const later = (f, ms) => { clearTimeout(r.rt); r.rt = setTimeout(() => { if (alive()) f(); }, ms); };
  const ahead = () => { const b = video.buffered, t = video.currentTime; for (let k = b.length - 1; k >= 0; k--) if (t >= b.start(k) - 0.1 && t <= b.end(k)) return b.end(k) - t; return 0; };   // só o trecho contínuo à frente
  /* Segurar a imagem até juntar o estoque (ver holdTarget). hold.since/grow/a acompanham se o estoque está crescendo. */
  const hold = { on: false, since: 0, grow: 0, a: 0 };
  const holdOn = () => { hold.on = r.held = true; hold.since = hold.grow = Date.now(); hold.a = ahead(); };
  const holdOff = () => { if (!hold.on) return; hold.on = r.held = false; video.play().catch(() => {}); };
  const holdStart = () => { if (!live || r.m !== 'ts' || target <= 0 || hold.on || userPaused) return; holdOn(); try { video.pause(); } catch { /* ok */ } };
  const holdTick = () => {
    if (!alive() || !hold.on) return;
    const a = ahead(), now = Date.now();
    if (a > hold.a + 0.05) { hold.a = a; hold.grow = now; }
    if (holdStep({ a, target, waited: now - hold.since, idle: now - hold.grow }) === 'go') holdOff();
  };

  const giveUp = (err) => {
    if (!alive()) return;
    r.done = true; clearInterval(r.wd); clearInterval(r.hd); clearTimeout(r.rt); teardown(video);
    onError(err || last || video.error || new Error('fail'));
  };
  /* A forma atual não abriu: tenta a próxima. Acabaram as formas: ao vivo reconecta; filme/série desiste e deixa o app explicar o motivo. */
  const next = (err) => {
    if (!alive()) return;
    if (err) last = err;
    clearTimeout(r.rt); teardown(video);
    if (++i < steps.length) return later(() => run(step(i)).catch(next), i === 0 ? 0 : GAP);
    if (!live) return giveUp(last);
    rounds++;
    if (!everStarted && rounds >= 3) return giveUp(last);   // 24 h / adulto que demoram a ligar já ganham espera extra dentro do proxy (f=1)
    reconnect('Canal indisponível');
  };
  /* Canal ao vivo nunca desiste depois que abriu: avisa e tenta de novo com espera crescente; a partir da 2ª vez alterna .ts ↔ .m3u8. */
  const reconnect = (why) => {
    if (!alive() || !live) return;
    clearTimeout(r.rt); teardown(video);
    r.recon++;
    const n = ++rtN, off = typeof navigator !== 'undefined' && navigator.onLine === false;
    const ms = Math.round(RT[Math.min(n, RT.length) - 1] * (0.85 + Math.random() * 0.3));
    status(off ? 'Sem internet. Vou tentar de novo assim que a conexão voltar.' : `${why || 'Canal indisponível'}. Tentando reconectar… (tentativa ${n})`);
    if (n > 1 && steps.length > 1) base = (base + 1) % steps.length;
    i = -1; rc = 0; stuck = 0; de = 0; started = false; switched = false;
    const go = () => { status('Carregando…'); next(); };
    later(go, ms);
    if (off && !r.wl) { r.wl = () => { if (alive()) { removeEventListener('online', r.wl); r.wl = null; later(go, 300); } }; addEventListener('online', r.wl); }
  };
  /* Reinicia a forma atual (mesmo endereço), sem passar para a outra. */
  const restart = (ms = 800) => { if (!alive()) return; const k = i; clearTimeout(r.rt); teardown(video); later(() => run(step(k)).catch(next), ms); };
  const mediaFix = (h) => {
    const n = ++de;
    if (h && n <= 2) { if (n === 2) { try { h.swapAudioCodec(); } catch { /* ok */ } } h.recoverMediaError(); return; }
    if (live && steps.length > 1 && !switched) { switched = true; return next(new Error('media')); }
    if (live) return reconnect('Falha ao decodificar o vídeo');
    giveUp(video.error || new Error('media'));
  };
  const recover = () => {
    stuck = 0;
    if (!started) return next(new Error('timeout'));   // esta forma não abriu a tempo: tenta a outra
    if (!live) return;
    const n = ++rc;
    if (n >= 3) return reconnect('Sinal perdido');
    if (n === 1 && r.m === 'hls' && r.inst) { try { r.inst.startLoad(-1); } catch { /* ok */ } video.play().catch(() => {}); return; }
    restart(500);
  };

  const run = async (s) => {
    if (!alive()) return;
    started = false; stuck = 0; lastT = -1; r.m = s.m; r.raw = !!s.raw;
    hold.on = r.held = false;
    if (live && s.m === 'ts' && target > 0) holdOn();   // começa segurando: o vídeo só toca depois de juntar o estoque
    const src = s.raw ? s.url : viaProxy(s.url, { c: token, s: slow, v: !live, f: slow });   // raw: sem proxy, o navegador pede direto ao servidor
    if (s.m === 'direct') {
      r.onErr = () => next(video.error);
      video.addEventListener('error', r.onErr);
      video.src = src;
    } else if (s.m === 'hls') {
      await load('hls');
      if (!alive()) return;
      const H = window.Hls;
      if (H?.isSupported()) {
        const mine = new H(hlsConfig(live, live && steps.length > 1 && !slow, slow, token, cfg().buf)); r.inst = mine;
        mine.on(H.Events.ERROR, (_, d) => {
          if (r.inst !== mine || !alive()) return;   // evento de uma tentativa já encerrada
          const cd = d.response?.code, deny = [401, 403, 404, 410].includes(cd);
          if (!d.fatal && !(live && !started && deny)) return;   // erro que o hls.js resolve sozinho
          if (!started || d.details === 'manifestParsingError') return next(d);   // não abriu (ou o .m3u8 devolveu outra coisa, muitas vezes .ts puro): outra forma
          if (d.type === H.ErrorTypes.MEDIA_ERROR) return mediaFix(mine);
          if (live) return reconnect('Sem resposta do servidor' + (cd ? ` (HTTP ${cd})` : ''));
          setTimeout(() => { if (alive() && r.inst === mine) { try { mine.startLoad(-1); } catch { /* ok */ } } }, 1500);
        });
        mine.loadSource(src); mine.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {   // iPhone/Safari
        r.onErr = () => next(video.error);
        video.addEventListener('error', r.onErr);
        video.src = src;
      } else throw new Error('unsupported');
    } else {
      await load('ts');
      if (!alive()) return;
      const M = window.mpegts;
      if (!M?.isSupported()) throw new Error('unsupported');
      const cfg = { enableWorker: false, liveBufferLatencyChasing: false };
      if (live) Object.assign(cfg, { enableStashBuffer: true, autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 30, autoCleanupMinBackwardDuration: 12 });
      if (slow) cfg.stashInitialSize = 524288;   // canal lento: junta mais antes de começar
      const mine = M.createPlayer({ type: 'mpegts', isLive: live, url: src }, cfg); r.inst = mine;
      mine.attachMediaElement(video);
      mine.on(M.Events.ERROR, (t, d, info) => {
        if (r.inst !== mine || !alive()) return;
        if (video.error) return;   // o vídeo já está em erro: quem trata é o aviso do vídeo (evita reiniciar duas vezes)
        if (!started) return next(Object.assign(new Error(d), { code: info?.code }));   // 401/403/404/410, formato inválido ou sem resposta: outra forma
        if (!live) return giveUp(new Error(d));
        if (++rc >= 3) return reconnect('Sinal perdido');
        restart(800);
      });
      mine.load();
    }
    if (!hold.on) video.play().catch(() => {});
  };

  /* Vigia: a cada segundo confere se a imagem anda; se parar, recupera sozinho (ao vivo) ou tenta a outra forma (se nem abriu). */
  const stabilize = () => {
    if (!(r.inst && r.m === 'ts')) return;
    const rate = bufRate(ahead(), video.playbackRate);
    if (video.playbackRate !== rate) { try { video.playbackRate = rate; } catch { /* ok */ } }
  };
  /* Medidas para o painel e detecção de imagem entrelaçada (só ao vivo, a cada 3 s, nos 2 primeiros minutos, até achar pente). */
  const det = createDetector(), hist = [];
  const observe = () => {
    if (video.paused || video.readyState < 3) { r.qa = null; return; }
    const now = Date.now(), q = video.getVideoPlaybackQuality?.();
    if (q && (!r.qa || now - r.qa.t >= 900)) { if (r.qa) r.fps = Math.max(0, (q.totalVideoFrames - r.qa.n) / ((now - r.qa.t) / 1000)); r.qa = { t: now, n: q.totalVideoFrames }; }
    if (!live || r.interlaced || now - r.t0 > 120000 || ++r.tk % 3) return;
    const c = det.sample(video); if (c == null) return;
    r.comb = c; hist.push(c); if (hist.length > 4) hist.shift();
    if (hist.filter((x) => x >= COMB_ON).length >= 2) { r.interlaced = true; try { opts.onInterlaced?.(true); } catch { /* ok */ } }
  };
  const tick = () => {
    if (!alive()) return;
    observe();
    if (userPaused || video.seeking) { stuck = 0; return; }
    if (hold.on && Date.now() - hold.grow < 3000) { stuck = 0; return; }   // juntando estoque (e chegando vídeo): não é travamento
    if (video.paused && !video.ended) video.play().catch(() => {});
    const t = video.currentTime, adv = Math.abs(t - lastT) > 0.25; lastT = t;
    if (adv && video.readyState >= 2) {
      if (!started) { started = true; everStarted = true; if (live && XL.test(url)) prefSet(url, r.m === 'ts' ? 'ts' : 'm3u8'); if (!live && r.m === 'direct') vodSet(url, r.raw ? 'raw' : 'proxy'); }   // lembra qual formato abriu neste canal
      stuck = 0; rc = 0; rounds = 0;
      if (++okTicks > 15) { de = 0; rtN = 0; okTicks = 16; }
      if (shown) status('');
      if (live) stabilize();
      return;
    }
    stuck++;
    if (live && started && stuck >= 8) status('Canal indisponível. Sem sinal, tentando recuperar…');
    const lim = started ? (live ? (slow ? 20 : 14) : Infinity) : (live ? (slow ? 25 : 12) : 40);
    if (stuck >= lim) recover();
  };
  const on = (t, f) => { r.ls.push([t, f]); video.addEventListener(t, f); };
  on('pause', () => { if (hold.on) return; userPaused = !video.ended && !video.seeking; });   // a pausa do estoque não é do usuário
  on('play', () => { userPaused = false; if (hold.on) holdOff(); });   // o usuário mandou tocar: não segura mais
  on('waiting', () => {
    const now = Date.now();
    if (started && !hold.on && ahead() < 0.3) holdStart();   // o estoque acabou: segura até juntar de novo (em vez de micro-paradas)
    if (!(started && live && now - stallAt > 3000)) return;
    stallAt = now; r.stalls++;
    /* .ts travando de novo e de novo: o .m3u8 guarda uns 3 trechos à frente e aguenta melhor o vai-e-vem da rede. Troca uma vez e lembra para este canal. */
    stallLog.push(now); while (stallLog.length && now - stallLog[0] > 60000) stallLog.shift();
    if (r.m === 'ts' && !fellBack && stallLog.length >= 4) {
      const k = steps.findIndex((s) => s.m === 'hls');
      if (k > -1) { fellBack = true; prefSet(url, 'm3u8'); i = (k - base + steps.length) % steps.length; status('O canal estava travando. Trocando para outro formato…'); restart(300); }
    }
  });
  on('ended', () => { if (live) reconnect('A transmissão terminou. Reabrindo o canal'); });   // arquivo contínuo (.mp4 em loop) acabou: o servidor segue para o próximo
  on('error', () => {   // erro de decodificação do vídeo (hls.js / mpegts.js); direct e HLS nativo já têm o seu
    if (r.onErr || !alive()) return;
    if (r.m === 'hls' && r.inst && started) return mediaFix(r.inst);
    if (!started) return next(video.error);
    if (!live) return giveUp(video.error);
    if (++rc >= 3) reconnect('Falha ao decodificar o vídeo'); else restart(800);
  });
  r.wd = setInterval(tick, 1000); r.hd = setInterval(holdTick, 250);
  next();
}
