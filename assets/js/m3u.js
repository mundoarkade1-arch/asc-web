// Parser M3U/M3U8 (IPTV). Só aceita URLs http(s).
// Duas formas: parseM3U(texto) para textos pequenos e parseM3UStream(stream) para listas grandes,
// lidas aos poucos (sem montar o arquivo inteiro na memória e sem travar a página).
export const MAX_ITEMS = 500000;

function makeState() { return { out: [], cur: null, truncated: false }; }

function feedLine(st, raw) {
  const l = raw.trim();
  if (!l || l.length > 4096) return;
  if (l.startsWith('#EXTINF')) {
    const i = l.indexOf(',');
    const meta = i > -1 ? l.slice(0, i) : l;
    const attr = (k) => (meta.match(new RegExp(k + '="([^"]*)"', 'i')) || [])[1]?.trim() || '';
    st.cur = {
      name: (i > -1 ? l.slice(i + 1).trim() : '') || attr('tvg-name') || 'Sem nome',
      logo: attr('tvg-logo'),
      group: attr('group-title') || 'Sem categoria',
    };
  } else if (l.startsWith('#EXTGRP:') && st.cur) {
    st.cur.group = l.slice(8).trim() || st.cur.group;
  } else if (l[0] !== '#') {
    if (/^https?:\/\//i.test(l)) {
      if (st.out.length < MAX_ITEMS) st.out.push({ id: st.out.length, url: l, ...(st.cur || { name: l, logo: '', group: 'Sem categoria' }) });
      else st.truncated = true;
    }
    st.cur = null;
  }
}

export function parseM3U(text) {
  const st = makeState();
  for (const raw of text.split(/\r?\n/)) feedLine(st, raw);
  return st.out;
}

/** Lê um ReadableStream (bytes) linha a linha. Devolve { items, truncated }.
 *  onProgress(qtdItens, bytesLidos) é chamado de vez em quando; maxBytes (opcional) interrompe leituras absurdas. */
export async function parseM3UStream(stream, { onProgress = () => {}, maxBytes = Infinity } = {}) {
  const st = makeState(), dec = new TextDecoder('utf-8'), rd = stream.getReader();
  let rest = '', bytes = 0, last = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) { try { await rd.cancel(); } catch { /* ignora */ } st.truncated = true; break; }
    rest += dec.decode(value, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop();
    if (rest.length > 8192) rest = '';       // linha absurda sem quebra: descarta
    for (const l of lines) feedLine(st, l);
    const now = Date.now();
    if (now - last > 250) { last = now; onProgress(st.out.length, bytes); await new Promise((r) => setTimeout(r)); }
  }
  rest += dec.decode();
  if (rest) feedLine(st, rest);
  onProgress(st.out.length, bytes);
  return { items: st.out, truncated: st.truncated };
}
