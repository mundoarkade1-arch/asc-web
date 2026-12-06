/* Splash de abertura: animação Lottie (assets/anim/loading.json) com a logo do app como peça central.
   - A linha vem do Lottie, na cor da marca; o quadrado do Lottie é substituído pela logo (mesmo movimento).
   - Os dados do app carregam em paralelo: aqui só se controla o overlay.
   - Sempre termina (tempo limite de segurança) e nunca deixa tela branca: o fundo é o da marca desde o 1º quadro. */
import { LottieMini, layerMatrix, cubic } from './lottie-mini.js';

const FPS = 30, FALL = 1000, SETTLE = 650, HOLD = 450, EXIT = 420;   // ms
const ANIM_TOTAL = FALL + SETTLE + HOLD, STATIC_TOTAL = 700;
const LOGO = 240, CENTER = 540;                                      // tamanho da logo e centro, em unidades do Lottie (1080)
const settleEase = cubic(0.25, 0.8, 0.3, 1.18);                      // chega com um leve quique

const css = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;

/* Mesma logo do símbolo #lg do index.html (viewBox 48). Desenhada centrada em (0,0). */
function drawLogo(ctx, size, ac, bg) {
  ctx.save(); ctx.scale(size / 48, size / 48); ctx.translate(-24, -24);
  ctx.fillStyle = ac; ctx.beginPath(); ctx.moveTo(14, 0); ctx.arcTo(48, 0, 48, 48, 14); ctx.arcTo(48, 48, 0, 48, 14); ctx.arcTo(0, 48, 0, 0, 14); ctx.arcTo(0, 0, 48, 0, 14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(19, 14); ctx.lineTo(34, 24); ctx.lineTo(19, 34); ctx.closePath(); ctx.fill();
  ctx.restore();
}

async function loadAnim(url) {
  try {
    const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined });
    if (!r.ok) throw 0;
    return new LottieMini(await r.json());
  } catch { return null; }   // sem animação: mostra a logo parada
}

/** Toca o splash dentro de `root` (precisa conter um <canvas>). Devolve uma Promise resolvida quando o overlay sai do DOM. */
export function runSplash(root, { reduced = false, onExit = () => {} } = {}) {
  const canvas = root.querySelector('canvas'), ctx = canvas.getContext('2d');
  const ac = css('--ac', '#5eead4'), bg = css('--bg', '#08171a');
  let P = 0, anim = null, shape = null, done = false, raf = 0, still = false;

  const fit = () => {
    const d = Math.min(devicePixelRatio || 1, 2);
    P = Math.max(1, Math.round(canvas.clientWidth * d));
    if (canvas.width !== P) canvas.width = canvas.height = P;
  };

  /* Pose da logo no instante t (ms): queda do Lottie, depois sobe e assenta no centro. */
  const pose = (t) => {
    const m = layerMatrix(shape, Math.min(t, FALL) * FPS / 1000), k = m.sx / 0.65;
    if (t <= FALL) return { x: m.x, y: m.y, rot: m.rot, k, line: 1 };
    const u = Math.min((t - FALL) / SETTLE, 1), e = settleEase(u), end = Math.PI * 4;   // 720° = rotação 0
    return { x: 540, y: m.y + (CENTER - m.y) * e, rot: m.rot + (end - m.rot) * e, k, line: 1 - Math.min(Math.max((u - 0.35) / 0.5, 0), 1) };
  };

  const frame = (t) => {
    ctx.clearRect(0, 0, P, P); ctx.save(); ctx.scale(P / 1080, P / 1080);
    let p = { x: CENTER, y: CENTER, rot: 0, k: 1, line: 0 };
    if (anim) {
      p = pose(t);
      if (p.line > 0) {
        ctx.globalAlpha = p.line;
        anim.draw(ctx, Math.min(t, FALL) * FPS / 1000, { only: ['LINE'], hooks: { LINE: { stroke: (c) => {
          const g = c.createLinearGradient(-297, 0, 366, 0); g.addColorStop(0, 'transparent'); g.addColorStop(0.18, ac); g.addColorStop(0.82, ac); g.addColorStop(1, 'transparent'); return g; } } } });
        ctx.globalAlpha = 1;
      }
    }
    ctx.translate(p.x, p.y); ctx.rotate(p.rot); drawLogo(ctx, LOGO * p.k, ac, bg);
    ctx.restore();
  };

  return new Promise((resolve) => {
    const finish = () => {
      if (done) return; done = true; cancelAnimationFrame(raf); clearTimeout(safety);
      onExit(); root.classList.add('exit');
      setTimeout(() => { root.remove(); resolve(); }, EXIT + 60);
    };
    const safety = setTimeout(finish, 6000);                          // nunca fica preso na abertura
    new ResizeObserver(() => { fit(); if (still) frame(0); }).observe(canvas);
    fit();

    (reduced ? Promise.resolve(null) : loadAnim(new URL('../anim/loading.json', import.meta.url))).then((a) => {
      anim = a; shape = a?.layer('Shape'); if (!shape) anim = null;
      root.classList.add('on');                                       // mostra o texto da marca (CSS)
      if (!anim) { still = true; frame(0); setTimeout(finish, STATIC_TOTAL); return; }
      let t0 = 0;
      const tick = (now) => {
        t0 ||= now; const t = now - t0;
        frame(t);
        t >= ANIM_TOTAL ? finish() : (raf = requestAnimationFrame(tick));
      };
      raf = requestAnimationFrame(tick);
    });
  });
}
