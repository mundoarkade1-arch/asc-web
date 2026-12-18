// Rolagem do site: roda do mouse suave, setas e arraste nas fileiras, botão "voltar ao topo" e sem efeito de hover enquanto rola.
// Tudo é desligado no Modo leve e com "reduzir movimento" no sistema. Touchpad e celular continuam com a rolagem nativa.
const root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const off = () => calm.matches || root.classList.contains('lite');
export const behavior = () => (off() ? 'auto' : 'smooth');   // para scrollIntoView / scrollBy em outras partes do app

/* 1. Roda do mouse: a página desliza até o destino em vez de pular de 100 em 100 px. */
let cur = 0, tgt = 0, raf = 0, last = 0;
const maxY = () => Math.max(0, root.scrollHeight - innerHeight);
const put = (y) => scrollTo({ top: y, behavior: 'instant' });
const step = (t) => {
  if (Math.abs(scrollY - cur) > 3) { raf = 0; return; }   // alguém mexeu na página (troca de aba, âncora, barra de rolagem): larga a animação
  const dt = Math.min(48, t - last || 16); last = t;
  cur += (tgt - cur) * (1 - Math.pow(1 - 0.14, dt / 16.67));   // ~14% do que falta por quadro a 60 fps, igual em qualquer taxa
  if (Math.abs(tgt - cur) < 0.4) { cur = tgt; put(cur); raf = 0; return; }
  put(cur); raf = requestAnimationFrame(step);
};
const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
/* Dentro de uma lista com rolagem própria (grade do player, sugestões, categorias) quem rola é ela, não a página. */
const inner = (el, dy) => {
  for (; el && el !== document.body && el !== root; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const o = getComputedStyle(el).overflowY; if (o !== 'auto' && o !== 'scroll') continue;
    if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
  }
  return false;
};
addEventListener('wheel', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.shiftKey || off() || root.classList.contains('playing') || document.querySelector('dialog[open]')) return;
  const mouse = e.deltaMode !== 0 || (e.deltaX === 0 && !!e.wheelDeltaY && e.wheelDeltaY % 120 === 0);   // roda com "degraus"; touchpad manda valores pequenos e já é suave
  if (!mouse || Math.abs(e.deltaX) > Math.abs(e.deltaY) || inner(e.target, e.deltaY)) { stop(); return; }
  const max = maxY(); if (max <= 0) return;
  e.preventDefault();
  if (!raf) { cur = tgt = scrollY; last = performance.now(); }
  const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
  tgt = Math.min(max, Math.max(0, tgt + dy));
  if (!raf) raf = requestAnimationFrame(step);
}, { passive: false });
addEventListener('keydown', (e) => { if (raf && /^( |PageUp|PageDown|Home|End|Arrow(Up|Down))$/.test(e.key)) stop(); });
addEventListener('pointerdown', stop, { passive: true });

/* 2. Enquanto a página rola, os cartazes não reagem ao mouse (hover repinta sombras e escala a cada passada e faz a rolagem engasgar). */
let quiet = 0, tick = 0;
const up = document.createElement('button');
up.type = 'button'; up.className = 'totop'; up.setAttribute('aria-label', 'Voltar ao topo'); up.tabIndex = -1;
const NS = 'http://www.w3.org/2000/svg';
const icon = (d) => { const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s; };
up.append(icon('M5 15l7-7 7 7'));
up.onclick = () => { stop(); scrollTo({ top: 0, behavior: behavior() }); };
(document.getElementById('app') || document.body).append(up);
addEventListener('scroll', () => {
  root.classList.add('scrolling'); clearTimeout(quiet); quiet = setTimeout(() => root.classList.remove('scrolling'), 140);
  if (!tick) tick = requestAnimationFrame(() => { tick = 0; const on = scrollY > 900; up.classList.toggle('on', on); up.tabIndex = on ? 0 : -1; });
}, { passive: true });

/* 3. Fileiras (filmes, séries, canais): setas nas pontas com o mouse e arraste com o botão pressionado. */
const arrow = (rail, dir) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'rnav ' + (dir < 0 ? 'prev' : 'next'); b.tabIndex = -1; b.setAttribute('aria-hidden', 'true');
  b.append(icon(dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'));
  b.onclick = () => rail.scrollBy({ left: dir * Math.max(240, rail.clientWidth * 0.85), behavior: behavior() });
  return b;
};
function dress(rail) {
  rail.dataset.nav = '1';
  if (rail.querySelector(':scope > .skel')) return;   // esqueleto de carregamento: é trocado logo em seguida
  const wrap = document.createElement('div'); wrap.className = 'railwrap';
  rail.replaceWith(wrap); wrap.append(rail, arrow(rail, -1), arrow(rail, 1));
  const upd = () => { const m = rail.scrollWidth - rail.clientWidth; wrap.classList.toggle('hl', rail.scrollLeft > 4); wrap.classList.toggle('hr', m - rail.scrollLeft > 4); };
  rail.addEventListener('scroll', upd, { passive: true }); new ResizeObserver(upd).observe(rail); upd();
  let sx = 0, sl = 0, id = -1, drag = false, moved = false;
  rail.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button !== 0) return; sx = e.clientX; sl = rail.scrollLeft; id = e.pointerId; drag = false; });
  rail.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - sx;
    if (!drag) { if (Math.abs(dx) < 8) return; drag = true; rail.classList.add('drag'); rail.setPointerCapture(id); }
    rail.scrollLeft = sl - dx;
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = -1; if (!drag) return;
    drag = false; moved = true; rail.classList.remove('drag'); setTimeout(() => { moved = false; });
  };
  rail.addEventListener('pointerup', end); rail.addEventListener('pointercancel', end);
  rail.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); } }, true);   // soltar depois de arrastar não abre o canal
  rail.addEventListener('dragstart', (e) => e.preventDefault());
}
let scan = 0;
const find = () => { scan = 0; document.querySelectorAll('.rail:not([data-nav])').forEach(dress); };
new MutationObserver(() => { if (!scan) scan = requestAnimationFrame(find); }).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
find();
