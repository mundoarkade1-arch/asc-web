/* Abertura: repete o Lottie assets/anim/loading.json (lottie-web "light", hospedado em assets/vendor) enquanto o site carrega e,
   quando está pronto, remove o overlay. Toque ou tecla pula. Se algo falhar, mostra só a logo por um instante e segue. */
const MIN = 1800, SAFETY = 20000, EXIT = 480;   // a animação gira (1 s por volta) até o site estar pronto, mas nunca some antes de ~2 voltas

// Pronto = a tela de login apareceu, ou a lista já saiu do carregamento (os esqueletos .skwrap sumiram).
const siteReady = () => document.readyState === 'complete' && (!document.getElementById('auth').hidden ||
  (!document.getElementById('app').hidden && document.getElementById('main').children.length > 0 && !document.querySelector('#main .skwrap')));

const loadScript = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });

export function runSplash(root, { reduced = false, onExit = () => {} } = {}) {
  return new Promise((resolve) => {
    let done = false, anim = null; const t0 = performance.now(), poll = setInterval(() => { if (performance.now() - t0 >= MIN && siteReady()) finish(); }, 150);
    const finish = () => {
      if (done) return; done = true; clearTimeout(safety); clearInterval(poll);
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
        anim = window.lottie.loadAnimation({ container: root.querySelector('.lot'), renderer: 'svg', loop: true, autoplay: true, animationData: data, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
        root.classList.add('on');
      } catch (e) { console.warn('Abertura animada falhou:', e); still(); }
    })();
  });
}
