import { viaProxy } from './proxy.js';
// hls.js e mpegts.js são carregados sob demanda (versões fixas).
const HLS = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
const TS = 'https://cdn.jsdelivr.net/npm/mpegts.js@1.7.3/dist/mpegts.js';
const cache = {};
const load = (src) => (cache[src] ??= new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = src; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer'; s.onload = res; s.onerror = () => { delete cache[src]; rej(new Error('lib')); };
  document.head.append(s);
}));
let inst = null;

export function stop(video) {
  if (inst) { inst.destroy(); inst = null; }
  video.removeAttribute('src');
  video.load();
}

export async function play(video, url, onError) {
  stop(video);
  const path = url.split('?')[0].toLowerCase();   // tipo pelo endereço original
  url = viaProxy(url);
  if (path.endsWith('.mp4') || path.endsWith('.webm')) {
    video.src = url;
  } else if (path.endsWith('.ts')) {
    await load(TS);
    if (!window.mpegts?.isSupported()) throw new Error('unsupported');
    inst = window.mpegts.createPlayer({ type: 'mpegts', isLive: true, url });
    inst.attachMediaElement(video);
    inst.on(window.mpegts.Events.ERROR, onError);
    inst.load();
  } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = url;
  } else {
    await load(HLS);
    const H = window.Hls;
    if (!H?.isSupported()) throw new Error('unsupported');
    inst = new H();
    inst.on(H.Events.ERROR, (_, d) => { if (d.fatal) onError(d); });
    inst.loadSource(url);
    inst.attachMedia(video);
  }
  video.play().catch(() => {});
}
