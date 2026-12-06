// Parser M3U/M3U8 (IPTV). Só aceita URLs http(s).
export function parseM3U(text) {
  const out = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.length > 4096) continue;
    if (l.startsWith('#EXTINF')) {
      const i = l.indexOf(',');
      const meta = i > -1 ? l.slice(0, i) : l;
      const attr = (k) => (meta.match(new RegExp(k + '="([^"]*)"', 'i')) || [])[1]?.trim() || '';
      cur = {
        name: (i > -1 ? l.slice(i + 1).trim() : '') || attr('tvg-name') || 'Sem nome',
        logo: attr('tvg-logo'),
        group: attr('group-title') || 'Sem categoria',
      };
    } else if (l.startsWith('#EXTGRP:') && cur) {
      cur.group = l.slice(8).trim() || cur.group;
    } else if (l[0] !== '#') {
      if (/^https?:\/\//i.test(l) && out.length < 100000) {
        out.push({ id: out.length, url: l, ...(cur || { name: l, logo: '', group: 'Sem categoria' }) });
      }
      cur = null;
    }
  }
  return out;
}
