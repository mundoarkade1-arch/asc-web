// Guia de programação (só contas Xtream): o que está passando e o que vem depois em cada canal ao vivo.
const dec = (s) => { try { return new TextDecoder().decode(Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0))); } catch { return String(s || ''); } };   // título vem em base64
export const streamId = (url) => /\/live\/[^/]+\/[^/]+\/(\d+)\./i.exec(url || '')?.[1] || '';

/** Resposta do get_short_epg → [{ t: título, a: início (ms), b: fim (ms) }] em ordem. */
export const listings = (r) => (Array.isArray(r?.epg_listings) ? r.epg_listings : [])
  .map((x) => ({ t: dec(x.title).trim(), a: +x.start_timestamp * 1000, b: +x.stop_timestamp * 1000 }))
  .filter((x) => x.t && x.a > 0 && x.b > x.a).sort((x, y) => x.a - y.a);

/** { now, next }: o que passa agora (ou null) e o próximo. */
export function around(list, at = Date.now()) {
  const i = list.findIndex((x) => x.a <= at && at < x.b);
  return i > -1 ? { now: list[i], next: list[i + 1] || null } : { now: null, next: list.find((x) => x.a > at) || null };
}
export const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/* No máximo 4 consultas ao mesmo tempo (a lista do painel pede só o que aparece na tela); cada canal é lembrado por 2 minutos. */
const cache = new Map(), queue = []; let busy = 0;
const pump = () => { while (busy < 4 && queue.length) { busy++; queue.shift()(); } };
export function guide(api, id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 120000) return hit.p;
  const p = new Promise((res) => {
    queue.push(() => api.q(`get_short_epg&stream_id=${id}&limit=3`, 8000).then(listings).catch(() => []).then(res).finally(() => { busy--; pump(); }));
    pump();
  });
  cache.set(id, { at: Date.now(), p }); return p;
}
