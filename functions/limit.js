// Limite por IP no /proxy: sem ele, qualquer pessoa poderia usar este servidor como proxy aberto e gastar a banda do dono.
// shortcut: contagem na memória de 1 processo; se um dia rodar em vários servidores, mover para um armazenamento compartilhado.
export function makeLimiter({ perMin = 4000, conc = 80, now = Date.now } = {}) {
  const win = new Map(), live = new Map();
  return {
    take(ip) {
      const t = now(), w = win.get(ip);
      if (!w || t - w.t >= 60000) win.set(ip, { t, n: 1 }); else if (++w.n > perMin) return false;
      const n = live.get(ip) || 0;
      if (n >= conc) return false;
      live.set(ip, n + 1); return true;
    },
    done(ip) { const n = (live.get(ip) || 1) - 1; if (n) live.set(ip, n); else live.delete(ip); },
    sweep() { const t = now(); for (const [k, w] of win) if (t - w.t >= 60000) win.delete(k); },
  };
}
