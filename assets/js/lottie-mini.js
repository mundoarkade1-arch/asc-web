/* Player Lottie mínimo (canvas 2D, sem dependências, sem eval).
   Cobre o que o arquivo assets/anim/loading.json usa: camadas de forma (ty 4), transformações
   animadas com curvas bézier, caminhos, traço, polígono (polystar) e preenchimento em degradê linear.
   Para animações mais complexas, troque por lottie-web (light) ou dotLottie hospedado em assets/vendor/. */

export const cubic = (x1, y1, x2, y2) => (x) => {
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 24; i++) {
    t = (lo + hi) / 2;
    const u = 1 - t, bx = 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t;
    bx < x ? (lo = t) : (hi = t);
  }
  const u = 1 - t;
  return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
};
const at = (v, i) => (Array.isArray(v) ? v[Math.min(i, v.length - 1)] : v);
const arr = (v) => (Array.isArray(v) ? v : [v]);

/** Valor de uma propriedade Lottie no quadro f (sempre devolve array). */
export function value(prop, f) {
  if (!prop.a) return arr(prop.k);
  const k = prop.k;
  if (f <= k[0].t) return arr(k[0].s);
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (f >= b.t) continue;
    const s = arr(a.s), e = arr(b.s);
    if (a.h) return s;
    const p = cubic(at(a.o.x, 0), at(a.o.y, 0), at(a.i.x, 0), at(a.i.y, 0))((f - a.t) / (b.t - a.t));
    return s.map((x, j) => x + (e[j] - x) * p);
  }
  return arr(k[k.length - 1].s);
}

export function layerMatrix(layer, f) {
  const ks = layer.ks, p = value(ks.p, f), a = value(ks.a, f), s = value(ks.s, f), r = value(ks.r, f)[0];
  return { x: p[0], y: p[1], rot: (r * Math.PI) / 180, sx: s[0] / 100, sy: s[1] / 100, ax: a[0], ay: a[1], o: value(ks.o, f)[0] / 100 };
}
const apply = (ctx, m) => { ctx.translate(m.x, m.y); ctx.rotate(m.rot); ctx.scale(m.sx, m.sy); ctx.translate(-m.ax, -m.ay); };

function path(ctx, k) {
  const { v, i, o, c } = k, n = v.length;
  ctx.moveTo(v[0][0], v[0][1]);
  const seg = (a, b) => ctx.bezierCurveTo(v[a][0] + o[a][0], v[a][1] + o[a][1], v[b][0] + i[b][0], v[b][1] + i[b][1], v[b][0], v[b][1]);
  for (let j = 0; j < n - 1; j++) seg(j, j + 1);
  if (c) { seg(n - 1, 0); ctx.closePath(); }
}
function polygon(ctx, it, f) {
  const n = Math.round(value(it.pt, f)[0]), R = value(it.or, f)[0], rot = ((value(it.r, f)[0] - 90) * Math.PI) / 180, [cx, cy] = value(it.p, f);
  for (let j = 0; j < n; j++) {
    const t = rot + (j * 2 * Math.PI) / n, x = cx + R * Math.cos(t), y = cy + R * Math.sin(t);
    j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}
function gradient(ctx, it, f) {
  const [x0, y0] = value(it.s, f), [x1, y1] = value(it.e, f), g = ctx.createLinearGradient(x0, y0, x1, y1), d = value(it.g.k, f);
  for (let j = 0; j < it.g.p; j++) {
    const q = j * 4;
    g.addColorStop(d[q], `rgb(${Math.round(d[q + 1] * 255)},${Math.round(d[q + 2] * 255)},${Math.round(d[q + 3] * 255)})`);
  }
  return g;
}
const rgb = (c) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

/** Desenha os grupos de uma camada. hooks.stroke/hooks.fill permitem aplicar a paleta da marca. */
function drawGroups(ctx, items, f, hooks) {
  for (const g of items) {
    if (g.ty !== 'gr') continue;
    ctx.save();
    const tr = g.it.find((x) => x.ty === 'tr');
    if (tr) { const p = value(tr.p, f), a = value(tr.a, f), s = value(tr.s, f); ctx.translate(p[0], p[1]); ctx.scale(s[0] / 100, s[1] / 100); ctx.translate(-a[0], -a[1]); }
    ctx.beginPath();
    for (const it of g.it) {
      if (it.ty === 'sh') path(ctx, it.ks.a ? it.ks.k[0].s[0] : it.ks.k); // caminhos animados não são suportados
      else if (it.ty === 'sr') polygon(ctx, it, f);
    }
    for (const it of g.it) {
      if (it.ty === 'gf' && !hooks?.skipFill) { ctx.fillStyle = gradient(ctx, it, f); ctx.fill(); }
      else if (it.ty === 'st') {
        ctx.lineWidth = value(it.w, f)[0]; ctx.lineCap = ['', 'butt', 'round', 'square'][it.lc] || 'butt'; ctx.lineJoin = ['', 'miter', 'round', 'bevel'][it.lj] || 'miter';
        ctx.strokeStyle = hooks?.stroke ? hooks.stroke(ctx, it) : rgb(value(it.c, f)); ctx.stroke();
      }
    }
    ctx.restore();
  }
}

export class LottieMini {
  constructor(data) { this.d = data; this.fr = data.fr; this.op = data.op; this.w = data.w; this.h = data.h; this.layers = [...data.layers].reverse(); }
  /** Lottie lista as camadas de cima para baixo; desenhamos de baixo para cima. */
  layer(name) { return this.layers.find((l) => l.nm === name); }
  draw(ctx, f, { hooks = {}, only } = {}) {
    for (const l of this.layers) {
      if (l.ty !== 4 || (only && !only.includes(l.nm)) || f < l.ip || f >= l.op) continue;
      const m = layerMatrix(l, f);
      ctx.save(); ctx.globalAlpha *= m.o; apply(ctx, m);
      drawGroups(ctx, l.shapes, f, hooks[l.nm] || hooks.all);
      ctx.restore();
    }
  }
}
