// Servidores http:// não podem ser acessados direto por um site https (conteúdo misto) nem costumam liberar CORS.
// Por isso passam pelo proxy do próprio site (functions/proxy.js). Endereços https:// vão direto.
//
// "Um canal por vez": cada canal aberto ganha um número (c=<sessão>.<n>, sempre crescente). Quando o proxy recebe um número maior,
// cancela tudo o que ainda estava aberto do canal anterior (o provedor libera a tela na hora). s=1 marca canal 24 h / adulto (lento para começar); v=1 marca filme/série (o proxy pede como player e tenta outras identificações se o provedor recusar).
const SID = (() => {
  try { return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''); } catch { return Math.random().toString(16).slice(2, 18).padEnd(16, '0'); }
})();
let seq = 0;
export const newToken = () => `${SID}.${++seq}`;
/** Avisa o proxy que o canal foi fechado: ele cancela o que ainda estiver aberto (sem ir ao provedor). */
export const releaseToken = () => `/proxy?release=${encodeURIComponent(newToken())}`;
/* https:// vai direto ao provedor (mais rápido), mas muitos provedores não liberam CORS no stream (a API libera, o canal não).
   Quando isso acontece o app chama learnProxy(): o servidor é lembrado e passa a ir pelo proxy (que não depende de CORS). Só o endereço do servidor é guardado. */
const PX = 'asc_px', learned = new Set();
try { for (const x of JSON.parse(localStorage.getItem(PX) || '[]')) if (typeof x === 'string') learned.add(x); } catch { /* sem armazenamento */ }
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
export const needsProxy = (u) => /^https:\/\//i.test(u) && learned.has(hostOf(u));
/** Marca o servidor de um endereço https:// como "precisa do proxy". true se for novidade. */
export function learnProxy(u) {
  const h = /^https:\/\//i.test(u) ? hostOf(u) : '';
  if (!h || learned.has(h)) return false;
  learned.add(h);
  try { localStorage.setItem(PX, JSON.stringify([...learned].slice(-30))); } catch { /* ok: vale até recarregar */ }
  return true;
}
export function forgetProxy() { learned.clear(); try { localStorage.removeItem(PX); } catch { /* ok */ } }
export const viaProxy = (u, o = {}) => (/^http:\/\//i.test(u) || (!o.img && needsProxy(u)) ? '/proxy?u=' + encodeURIComponent(u) + (o.s ? '&s=1' : '') + (o.v ? '&v=1' : '') + (o.f ? '&f=1' : '') + (o.c ? '&c=' + encodeURIComponent(o.c) : '') : u);
/** Põe o número do canal (e s=1) num endereço do próprio proxy que já exista (trechos e chaves de playlists HLS). */
export const tagProxy = (u, o = {}) => (/\/proxy\?u=/.test(u) && !/[?&]c=/.test(u) ? u + (o.s ? '&s=1' : '') + (o.c ? '&c=' + encodeURIComponent(o.c) : '') : u);
