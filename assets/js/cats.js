// Organização das categorias por assunto. TV ao vivo: Jogos do dia, Lutas, Reality shows, Canais abertos, Esportes, Filmes e séries...
// Canais 24 horas, e por último Outros, Rádio e Adultos. Filmes/Séries: Lançamentos primeiro, depois Streamings e gêneros, adulto por último.
const nz = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ADULT = /adult|xxx|\+\s?18|18\s?\+|porn|er[óo]tic|sexo|hentai|nsfw/i;
const RADIO = /r[aá]dio|radio/i;
/* "24 horas", "24h", "24hs", "24/7"... escrito no nome da categoria ou do canal. */
const H24_SRC = '(^|[^a-z0-9])(24 ?(h|hs|hr|hrs|horas?)|24[\\/x -]?7)(?![a-z0-9])';
const H24 = new RegExp(H24_SRC, 'i'), H24_ALL = new RegExp(H24_SRC, 'gi');
export const is24h = (s) => H24.test(String(s || ''));
const SEC24 = 'Canais 24 horas';
/* Ordem na tela = ordem desta lista (e também a prioridade quando o nome cai em duas): Jogos do dia, Lutas, Reality, Canais abertos
   (Globo/Record/SBT/Band regionais), Esportes, Filmes e séries... Canais 24 horas vêm depois dos assuntos de TV, e Outros, Rádio e Adultos por último. */
const LIVE = [
  ['Jogos do dia', /jogos?\s*(do\s*)?dia|jogos?\s*de\s*hoje|jogos?\s*ao\s*vivo|eventos?|ppv|rodada/i],
  ['Lutas', /(^|[^a-z])(lutas?|ufc|mma|boxe|combate|wwe|fight)([^a-z]|$)/i],
  ['Reality shows', /reality|bbb|big\s*brother|fazenda|patr[aã]o|power\s*couple|no\s*limite|masterchef|ilha\s*record/i],
  ['Canais abertos', /abert|regional|(^|[^a-z])(globo|record(?!\s*news)|sbt|band|redetv|rede\s*tv)([^a-z]|$)/i],
  ['Esportes', /esporte|sport|futebol|espn|premiere|nba|nfl|bein/i],
  ['Filmes e séries', /filme|s[ée]rie|cinema|movie|telecine|hbo|netflix|lan[cç]amento|vod/i],
  ['Novelas', /novela|dorama|retr[ôo]|cl[aá]ssic/i],
  ['Documentários', /document/i],
  ['Notícias', /not[ií]cia|news|jornal/i],
  ['Infantil', /infantil|kids|crian[cç]a|desenho|cartoon/i],
  ['Música', /m[uú]sica|music|clipe/i],
];
/* Filmes e séries: os padrões olham o texto sem acento e só no começo de palavra ("animação" não vira "ação"). */
const VOD = [
  ['Lançamentos', /(^|[^a-z])(lancamento|novidade|estreia|recente|new($|[^a-z]))/],
  ['Streamings', /netflix|disney|prime ?video|amazon|globoplay|apple ?tv|paramount|crunchyroll|discovery|(^|[^a-z])(hbo|max|telecine|youtube|peacock|hulu)($|[^a-z])/],
  ['Ação e aventura', /(^|[^a-z])(acao|aventura|action|adventure|guerra|faroeste|western|heroi|super ?heroi)/],
  ['Terror e suspense', /(^|[^a-z])(terror|horror|suspense|thriller|misterio|crime|policial)/],
  ['Comédia', /(^|[^a-z])(comedia|comedy|humor|stand ?up)/],
  ['Drama', /(^|[^a-z])(drama|biografia)/],
  ['Romance', /(^|[^a-z])(romance|romantic)/],
  ['Ficção e fantasia', /(^|[^a-z])(ficcao|fantasia|sci ?fi|fantasy)/],
  ['Animação e infantil', /(^|[^a-z])(animacao|animation|infantil|kids|crianca|desenho|cartoon|familia)/],
  ['Documentários', /(^|[^a-z])(document)/],
  ['Nacionais', /(^|[^a-z])(nacional|nacionais|brasil|brazil|br)($|[^a-z])/],
];
const SERIES_EXTRA = [
  ['Lançamentos', VOD[0][1]],
  ['Novelas e doramas', /(^|[^a-z])(novela|dorama|k ?drama)/],
  ['Animes', /(^|[^a-z])(anime)/],
];
const VOD_LISTS = { movie: VOD, series: [...SERIES_EXTRA, ...VOD.slice(1)] };
const FALLBACK = { live: 'Outros canais', movie: 'Outras categorias', series: 'Outras categorias' };

export function catParts(cat) {
  const t = String(cat || '').trim().replace(/(\d)\/(\d)/g, '$1\u2215$2');   // "24/7" não é separador de prefixo
  const m = /^([^|»>/]{1,14}?)\s*[|»>/]+\s*(\S.*)$/.exec(t), back = (x) => x.replace(/\u2215/g, '/');
  return m ? { prefix: back(m[1].trim()).toUpperCase(), label: back(m[2].trim()) } : { prefix: '', label: back(t) || 'Geral' };
}

/** Em qual assunto a categoria cai. kind: 'live' | 'movie' | 'series'. */
export function sectionOf(cat, kind = 'live') {
  const raw = String(cat || '');
  if (ADULT.test(raw)) return { name: 'Adultos', rank: 1002 };
  if (kind === 'live') {
    if (RADIO.test(raw)) return { name: 'Rádio', rank: 1001 };
    if (is24h(raw)) return { name: SEC24, rank: LIVE.length };   // todos os "24 horas" numa zona só (antes de cair em "Filmes e séries" etc.), depois dos assuntos de TV
    const i = LIVE.findIndex(([, re]) => re.test(raw));
    return i > -1 ? { name: LIVE[i][0], rank: i } : { name: FALLBACK.live, rank: 500 };
  }
  const list = VOD_LISTS[kind] || VOD, t = nz(raw), i = list.findIndex(([, re]) => re.test(t));
  return i > -1 ? { name: list[i][0], rank: i } : { name: FALLBACK[kind] || FALLBACK.movie, rank: 500 };
}

/** Tira "24 horas" do nome de uma categoria que já está na zona 24 horas ("24H | FILMES" -> "FILMES"). */
const clean24 = (s) => s.replace(H24_ALL, '$1').replace(/^[\s\-–—:|»>/]+|[\s\-–—:|»>/]+$/g, '').replace(/\s{2,}/g, ' ').trim() || s;

/** Canais ao vivo com "24 horas" escrito no NOME, mas numa categoria que não diz isso (ex.: "FILMES"), vão para a zona 24 horas.
 *  Entram na subcategoria 24 h de mesmo nome se ela existir ("24H FILMES"); senão criam "24 HORAS | FILMES". A categoria original fica
 *  em cat0 (favoritos). Pode rodar de novo sem efeito. */
export function group24h(list) {
  const key = (cat) => nz(clean24(catParts(cat).label)), known = new Map();
  for (const c of list) if (is24h(c.cat) && !ADULT.test(c.cat) && !RADIO.test(c.cat)) { const k = key(c.cat); if (!known.has(k)) known.set(k, c.cat); }
  for (const c of list) {
    if (is24h(c.cat) || RADIO.test(c.cat || '') || !is24h(c.name) || isAdult(c.cat, c.name)) continue;
    const k = nz(catParts(c.cat).label);
    c.cat0 = c.cat; c.cat = known.get(k) || `24 HORAS | ${catParts(c.cat).label}`;
  }
  return list;
}

/** Recebe os itens (cada um com .cat) e devolve seções [{name, count, cats:[{cat,label,prefix,count}]}] já ordenadas. */
export function buildCats(items, kind = 'live') {
  const counts = new Map();
  for (const c of items) counts.set(c.cat, (counts.get(c.cat) || 0) + 1);
  const by = new Map();
  for (const [cat, count] of counts) {
    let { prefix, label } = catParts(cat); const s = sectionOf(cat, kind);
    if (s.name === SEC24) { label = clean24(label); if (/^24/.test(prefix)) prefix = ''; }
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
const LOOP = /(^|[^a-z0-9])(24 ?(h|hs|hr|hrs|horas?)|24[\/x -]?7|loop|maratona)($|[^a-z0-9])/;
const ADULT_NAME = /(^|[^a-z0-9])(xxx|playboy|sextreme|penthouse|brazzers|hustler|porn[oa]?|hentai|sexy ?hot|\+ ?18|18 ?\+)($|[^a-z0-9])/;
export const isAdult = (cat, name = '') => ADULT.test(String(cat || '')) || ADULT_NAME.test(nz(name));
/** Destaques do Início: os n itens mais novos com capa, sem conteúdo adulto. Categorias de lançamentos/novidades vêm primeiro;
 *  dentro de cada grupo, o mais recente primeiro (campo `added`, quando o servidor informa; senão vale a ordem da lista). */
export function featured(list, n, hasImg) {
  const rank = (c) => (VOD[0][1].test(nz(c.cat)) ? 0 : 1);
  return list.map((c, i) => [c, i]).filter(([c]) => hasImg(c) && !isAdult(c.cat, c.name))
    .sort((a, b) => rank(a[0]) - rank(b[0]) || (b[0].added || 0) - (a[0].added || 0) || a[1] - b[1]).slice(0, n).map((x) => x[0]);
}
export const isLoop = (name, cat) => isAdult(cat, name) || LOOP.test(nz(`${cat || ''} ${name || ''}`));
