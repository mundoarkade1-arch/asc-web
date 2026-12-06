import { viaProxy } from './proxy.js';
// hls.js e mpegts.js ficam em assets/vendor (versões fixas, sem CDN) e são carregados só quando preciso.
const LIB = { hls: 'hls.min.js', ts: 'mpegts.js' };
const cache = {};
const load = (name) => (cache[name] ??= new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = new URL('../vendor/' + LIB[name], import.meta.url).href; s.onload = res; s.onerror = () => { delete cache[name]; rej(new Error('lib')); };
  document.head.append(s);
}));
const DIRECT = new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'ogv', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'flv', 'mpg', 'mpeg', 'wmv', '3gp']);
const GAP = 2500;
let inst = null, onVideoError = null, sid = 0;   // sid muda a cada stop(): respostas atrasadas de uma tentativa antiga são ignoradas

export function stop(video) {
  sid++;
  if (inst) { try { inst.destroy(); } catch { /* ok */ } inst = null; }
  if (onVideoError) { video.removeEventListener('error', onVideoError); onVideoError = null; }
  video.removeAttribute('src');
  video.load();
}

/** Toca `url`. Tenta, em ordem, os métodos que fazem sentido para o endereço; se um falhar, passa ao próximo.
 *  kind: 'live' | 'movie' | 'series' (muda a ordem quando o endereço não tem extensão). onError(erro) só é chamado se todos falharem. */
export async function play(video, url, onError, kind = 'live') {
  stop(video);
  const my = sid, alive = () => my === sid;
  let path = ''; try { path = new URL(url).pathname.toLowerCase(); } catch { /* ok */ }
  const ext = (path.match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const live = kind === 'live';
  const chain = DIRECT.has(ext) ? ['direct'] : ext === 'm3u8' || ext === 'm3u' ? ['hls', 'ts'] : ext === 'ts' ? ['ts', 'hls'] : live ? ['ts', 'hls'] : ['direct', 'ts', 'hls'];
  const tsUrl = url.replace(/\.m3u8?(\?.*)?$/i, '.ts$1');   // painéis Xtream: o mesmo canal também sai em .ts
  let i = -1, last = null;

  const next = (err) => {
    if (!alive()) return;
    last = err || last;
    if (inst) { try { inst.destroy(); } catch { /* ok */ } inst = null; }
    if (onVideoError) { video.removeEventListener('error', onVideoError); onVideoError = null; }
    if (++i >= chain.length) { onError(last || video.error || new Error('fail')); return; }
    const step = chain[i], go = () => { if (alive()) run(step).catch(next); };
    if (i === 0) go(); else setTimeout(go, GAP);   // espera o provedor soltar a conexão anterior (conta com 1 tela)
  };
  const run = async (step) => {
    if (step === 'direct') {
      onVideoError = () => next(video.error);
      video.addEventListener('error', onVideoError);
      video.src = viaProxy(url);
    } else if (step === 'hls') {
      await load('hls');
      if (!alive()) return;
      const H = window.Hls;
      if (H?.isSupported()) {
        const mine = new H({ enableWorker: true, lowLatencyMode: false }); inst = mine;
        let fixed = false;
        mine.on(H.Events.ERROR, (_, d) => {
          if (inst !== mine || !d.fatal) return;   // evento de uma tentativa já encerrada, ou erro que o hls.js resolve sozinho
          if (d.type === H.ErrorTypes.MEDIA_ERROR && !fixed) { fixed = true; mine.recoverMediaError(); } else next(d);
        });
        mine.loadSource(viaProxy(url)); mine.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {   // iPhone/Safari
        onVideoError = () => next(video.error);
        video.addEventListener('error', onVideoError);
        video.src = viaProxy(url);
      } else throw new Error('unsupported');
    } else {
      await load('ts');
      if (!alive()) return;
      const M = window.mpegts;
      if (!M?.isSupported()) throw new Error('unsupported');
      const mine = M.createPlayer({ type: 'mpegts', isLive: live, url: viaProxy(tsUrl) }, { enableWorker: false, liveBufferLatencyChasing: live }); inst = mine;
      mine.attachMediaElement(video);
      mine.on(M.Events.ERROR, (t, d) => { if (inst === mine) next(d); });
      mine.load();
    }
    video.play().catch(() => {});
  };
  next();
}
