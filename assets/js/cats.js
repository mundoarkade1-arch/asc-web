// Organização das categorias: separa o prefixo ("BR | FILMES" → BR + FILMES), agrupa, ordena e põe adulto por último.
const ADULT = /adult|xxx|\+\s?18|18\s?\+|porn|er[óo]tic|sexo/i;
const BR = /^(BR|BRASIL|BRAZIL)$/;

export function catParts(cat) {
  const t = String(cat || '').trim();
  const m = /^([^|»>/]{1,14}?)\s*[|»>/]+\s*(\S.*)$/.exec(t);
  return m ? { prefix: m[1].trim().toUpperCase(), label: m[2].trim() } : { prefix: '', label: t || 'Geral' };
}

/** Recebe os itens (cada um com .cat) e devolve grupos [{prefix, count, cats:[{cat,label,count}]}] já ordenados. */
export function buildCats(items) {
  const counts = new Map();
  for (const c of items) counts.set(c.cat, (counts.get(c.cat) || 0) + 1);
  const by = new Map();
  for (const [cat, count] of counts) {
    const { prefix, label } = catParts(cat);
    const key = ADULT.test(cat) ? '+18' : prefix;
    let g = by.get(key); if (!g) by.set(key, g = { prefix: key, count: 0, cats: [] });
    g.cats.push({ cat, label, count }); g.count += count;
  }
  const rank = (p) => (BR.test(p) ? 0 : p === '' ? 2 : p === '+18' ? 3 : 1);
  const groups = [...by.values()].sort((a, b) => rank(a.prefix) - rank(b.prefix) || a.prefix.localeCompare(b.prefix, 'pt-BR'));
  for (const g of groups) g.cats.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { numeric: true }));
  return groups;
}
