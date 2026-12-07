import { viaProxy } from './proxy.js';
// O ASC DESK monta a lista de filmes e séries pelo get.php (a lista M3U do próprio servidor), e o site monta pela API (player_api).
// Alguns provedores entregam o filme em outro servidor/porta ou com outra extensão, e só a lista M3U diz o endereço certo.
// Quando o endereço montado pela API é recusado (403), o site procura o endereço do mesmo filme/episódio nessa lista e tenta com ele.

/** Número do filme/episódio no endereço montado pela API (…/movie/usuário/senha/123.mp4). */
export const idOf = (url) => (/\/(?:movie|series)\/[^/]+\/[^/]+\/(\d+)\.[a-z0-9]+(?:\?.*)?$/i.exec(url) || [])[1] || '';
/** Procura num texto M3U (pode estar cortado no meio) o endereço do filme/episódio `id`. */
export function pickUrl(text, kind, id) {
  const m = new RegExp(`^https?://\\S*/${kind}/[^/\\s]+/[^/\\s]+/${id}\\.[a-z0-9]+(?:\\?\\S*)?\\s*$`, 'im').exec(text);
  return m ? m[0].trim() : '';
}
/** Lê a lista do servidor aos poucos e para assim que achar o item (não precisa baixar tudo). Devolve '' se não achar. */
export async function findInList(api, url, { ms = 90000 } = {}) {
  const id = idOf(url), kind = /\/series\//i.test(url) ? 'series' : 'movie';
  if (!id || !api?.base) return '';
  const list = `${api.base}/get.php?username=${encodeURIComponent(api.u)}&password=${encodeURIComponent(api.p)}&type=m3u_plus&output=ts`;
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(viaProxy(list), { credentials: 'omit', referrerPolicy: 'no-referrer', signal: ac.signal });
    if (!r.ok || !r.body) return '';
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const cut = buf.lastIndexOf('\n');
      if (cut < 0) { if (buf.length > 1e6) buf = ''; continue; }
      const hit = pickUrl(buf.slice(0, cut), kind, id);
      if (hit) { rd.cancel().catch(() => {}); return hit; }
      buf = buf.slice(cut + 1);
    }
    return pickUrl(buf, kind, id);
  } catch { return ''; } finally { clearTimeout(timer); }
}
