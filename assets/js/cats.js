// Organização das categorias por assunto, na ordem que o usuário quer: Jogos do dia, Canais abertos, Documentários,
// Novelas, Filmes e séries, Esportes... e por último Rádio e Adultos. Em Filmes/Séries: Lançamentos primeiro, adulto por último.
const ADULT = /adult|xxx|\+\s?18|18\s?\+|porn|er[óo]tic|sexo/i;
const RADIO = /r[aá]dio|radio/i;
const LIVE = [
  ['Jogos do dia', /jogos?\s*(do\s*)?dia|jogos?\s*de\s*hoje|jogos?\s*ao\s*vivo|eventos?|ppv|rodada/i],
  ['Canais abertos', /abert/i],
  ['Documentários', /document/i],
  ['Novelas', /novela|dorama|retr[ôo]|cl[aá]ssic/i],
  ['Filmes e séries', /filme|s[ée]rie|cinema|movie|telecine|hbo|netflix|lan[cç]amento|vod/i],
  ['Esportes', /esporte|sport|futebol|espn|premiere|combate|ufc|nba|nfl|bein/i],
  ['Notícias', /not[ií]cia|news|jornal/i],
  ['Infantil', /infantil|kids|crian[cç]a|desenho|cartoon/i],
  ['Música', /m[uú]sica|music|clipe/i],
];
const VOD = [['Lançamentos', /lan[cç]amento|novidade|estreia|\bnew\b/i]];

export function catParts(cat) {
  const t = String(cat || '').trim();
  const m = /^([^|»>/]{1,14}?)\s*[|»>/]+\s*(\S.*)$/.exec(t);
  return m ? { prefix: m[1].trim().toUpperCase(), label: m[2].trim() } : { prefix: '', label: t || 'Geral' };
}

/** Em qual assunto a categoria cai. kind: 'live' | 'movie' | 'series'. */
export function sectionOf(cat, kind = 'live') {
  const list = kind === 'live' ? LIVE : VOD;
  if (ADULT.test(cat)) return { name: 'Adultos', rank: 1002 };
  if (kind === 'live' && RADIO.test(cat)) return { name: 'Rádio', rank: 1001 };
  const i = list.findIndex(([, re]) => re.test(cat));
  return i > -1 ? { name: list[i][0], rank: i } : { name: kind === 'live' ? 'Outros canais' : 'Categorias', rank: 500 };
}

/** Recebe os itens (cada um com .cat) e devolve seções [{name, count, cats:[{cat,label,prefix,count}]}] já ordenadas. */
export function buildCats(items, kind = 'live') {
  const counts = new Map();
  for (const c of items) counts.set(c.cat, (counts.get(c.cat) || 0) + 1);
  const by = new Map();
  for (const [cat, count] of counts) {
    const { prefix, label } = catParts(cat), s = sectionOf(cat, kind);
    let g = by.get(s.name); if (!g) by.set(s.name, g = { name: s.name, rank: s.rank, count: 0, cats: [] });
    g.cats.push({ cat, label, prefix, count }); g.count += count;
  }
  const br = (p) => (/^(BR|BRASIL|BRAZIL)$/.test(p) ? 0 : 1);
  const groups = [...by.values()].sort((a, b) => a.rank - b.rank);
  for (const g of groups) g.cats.sort((a, b) => br(a.prefix) - br(b.prefix) || a.label.localeCompare(b.label, 'pt-BR', { numeric: true }));
  return groups;
}

/* Canais 24 h e adultos rodam numa fila de arquivos em loop no servidor (um filme/episódio atrás do outro). Muitos só montam a fila
   quando chega o 1º pedido (demoram para começar) e trocam de arquivo no meio. O player trata esses canais de outro jeito
   (.ts primeiro, mais paciência, reconexão automática). Mesma regra do ASC DESK. */
const nz = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const LOOP = /(^|[^a-z0-9])(24 ?(h|hs|hr|hrs|horas?)|24[\/x -]?7|loop|maratona)($|[^a-z0-9])/;
const ADULT_NAME = /(^|[^a-z0-9])(xxx|playboy|sextreme|penthouse|brazzers|hustler|porn[oa]?|hentai|sexy ?hot|\+ ?18|18 ?\+)($|[^a-z0-9])/;
export const isAdult = (cat, name = '') => ADULT.test(String(cat || '')) || ADULT_NAME.test(nz(name));
export const isLoop = (name, cat) => isAdult(cat, name) || LOOP.test(nz(`${cat || ''} ${name || ''}`));
