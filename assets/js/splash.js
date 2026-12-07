/* Abertura: toca o Lottie assets/anim/loading.json (lottie-web "light", hospedado em assets/vendor) e, quando termina,
   remove o overlay e libera o login. Toque ou tecla pula. Se algo falhar, mostra só a logo por um instante e segue. */
const BRAND = [0.788, 0.647, 0.416];          // #c9a56a (champanhe), cor da marca (--ac)
const SPEED = 1.8, SAFETY = 9000, EXIT = 480;  // 240 quadros a 30 fps / 1,8 ≈ 4,4 s

/* Troca as cores do arquivo (rosa/azul do arquivo original) pela cor da marca, sem mexer no movimento. */
function recolor(node) {
  if (Array.isArray(node)) return node.forEach(recolor);
  if (!node || typeof node !== 'object') return;
  if (node.ty === 'st' && node.c && !node.c.a) node.c.k = [...BRAND, 1];
  if (node.ty === 'gf' && node.g?.k) {
    const paint = (a) => { if (Array.isArray(a) && a.length >= 12) [0.78, 1, 0.55].forEach((m, i) => { const q = i * 4; a[q + 1] = BRAND[0] * m; a[q + 2] = BRAND[1] * m; a[q + 3] = BRAND[2] * m; }); };
    if (node.g.k.a) node.g.k.k.forEach((kf) => { paint(kf.s); paint(kf.e); }); else paint(node.g.k.k);
  }
  Object.values(node).forEach(recolor);
}

const loadScript = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });

export function runSplash(root, { reduced = false, onExit = () => {} } = {}) {
  return new Promise((resolve) => {
    let done = false, anim = null;
    const finish = () => {
      if (done) return; done = true; clearTimeout(safety);
      removeEventListener('keydown', finish); root.removeEventListener('pointerdown', finish);
      try { anim?.destroy(); } catch { /* ok */ }
      onExit(); root.classList.add('exit');
      setTimeout(() => { root.remove(); resolve(); }, EXIT + 60);
    };
    const safety = setTimeout(finish, SAFETY);
    addEventListener('keydown', finish); root.addEventListener('pointerdown', finish);
    const still = () => { root.classList.add('on', 'still'); root.querySelector('.lot').innerHTML = '<svg viewBox="0 0 48 48"><use href="#lg"/></svg>'; setTimeout(finish, 900); };
    if (reduced) return still();
    (async () => {
      try {
        const [data] = await Promise.all([
          fetch(new URL('../anim/loading.json', import.meta.url), { credentials: 'omit' }).then((r) => r.json()),
          loadScript(new URL('../vendor/lottie_light.min.js', import.meta.url).href),
        ]);
        recolor(data);
        anim = window.lottie.loadAnimation({ container: root.querySelector('.lot'), renderer: 'svg', loop: false, autoplay: true, animationData: data, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
        anim.setSpeed(SPEED);
        root.classList.add('on');
        anim.addEventListener('complete', () => setTimeout(finish, 250));
      } catch (e) { console.warn('Abertura animada falhou:', e); still(); }
    })();
  });
}
