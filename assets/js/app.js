import { parseM3U, parseM3UStream, MAX_ITEMS } from './m3u.js';
import { idbGet, idbSet } from './storage.js';
import * as player from './player.js';
import { runSplash } from './splash.js';
import { viaProxy, learnProxy, forgetProxy } from './proxy.js';
import { liveExt, accountProblem } from './account.js';
import { catParts, buildCats, isLoop, is24h, group24h, isAdult, featured } from './cats.js';
import { findInList } from './vodfix.js';
import { cfg, upsert, rename, remove, sessOf, activeRef } from './settings.js';
import { buildConfig } from './config.js';
import { createDeinterlacer } from './deint.js';
import { streamId, around, guide, hhmm } from './epg.js';
import { behavior } from './scroll.js';

document.documentElement.classList.toggle('lite', cfg().lite);   // Configurações > Modo leve

const $ = (s) => document.querySelector(s);
const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) n === 'class' ? (e.className = v) : n.startsWith('on') ? e.addEventListener(n.slice(2), v) : e.setAttribute(n, v);
  e.append(...k); return e;
};
const KIND = { live: 'TV ao vivo', movie: 'Filmes', series: 'Séries' };
const ST = { items: { live: [], movie: [], series: [] }, tab: 'home', sess: null, api: null, fav: new Set(), seen: new Set(), cats: {} };
let catIdx = null, NOW = null;   // catIdx: itens de cada categoria (para Anterior/Próximo); NOW: o que está tocando
const safe = (u, p = ['https:']) => { try { const x = new URL(u); return p.includes(x.protocol) && !x.username && !x.password ? x.href : ''; } catch { return ''; } };
const HTTP = ['https:', 'http:'];
const isImg = (u) => !!safe(u, HTTP);
const imgSrc = (u) => viaProxy(safe(u, HTTP), { img: true });
/* Capa que não abre direto (o site da imagem recusa o navegador, tipo errado): tenta uma vez pelo proxy; se falhar de novo, esconde. */
const imgTry = (i, u, hide) => { let again = true; i.onerror = () => { if (again && !i.src.includes('/proxy?u=')) { again = false; i.src = '/proxy?u=' + encodeURIComponent(safe(u, HTTP)); } else hide(); }; i.src = imgSrc(u); };   // imagem não precisa de CORS: https fica direto
const nm = (s) => String(s ?? '').slice(0, 200);
const sig = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);   // aparelhos antigos não têm
const FO = (ms = 120000) => ({ referrerPolicy: 'no-referrer', credentials: 'omit', signal: sig(ms) });   // Xtream com lista grande demora
const LIST_TIMEOUT = 15 * 60 * 1000;   // baixar lista M3U grande (dezenas/centenas de MB)
let fails = 0, lockUntil = 0;
const SE = /^(.*?)[\s._-]*[Ss](\d{1,2})[\s._-]*[Ee](\d{1,3})\b/;   // "Nome S01E02"
const kindOf = (c) => {
  const g = String(c.group).toLowerCase(), u = c.url;
  if (/\/series\//i.test(u) || SE.test(c.name)) return 'series';
  if (/\/movie\//i.test(u)) return 'movie';
  if (/\/live\//i.test(u)) return 'live';   // endereço Xtream de canal: é TV ao vivo, qualquer que seja o nome do grupo
  if (is24h(g) || /canais|ao vivo/.test(g)) return 'live';   // "24 horas filmes" é canal, não filme
  if (/s[eé]rie|novela|dorama|anime|temporada/.test(g)) return 'series';
  if (/\.(mp4|mkv|avi|mov|wmv)(\?|$)/i.test(u) || /filme|movie|vod|cinema|lan[cç]amento/.test(g)) return 'movie';
  return 'live';
};
const catOf = (g) => String(g || '').trim().replace(/\s+/g, ' ').slice(0, 80) || 'Geral';   // nome completo; o prefixo (BR | ...) é separado em cats.js
/* Episódios soltos ("Nome S01E02") viram uma série só, com os episódios dentro. */
function groupSeries(list) {
  const by = new Map(), out = [];
  for (const c of list) {
    const m = SE.exec(c.name);
    if (!m) { out.push(c); continue; }
    const title = m[1].trim().replace(/[-–:|]+$/, '').trim() || c.name, k = title.toLowerCase();
    let g = by.get(k);
    if (!g) { g = { kind: 'series', name: nm(title), logo: c.logo, group: c.group, cat: c.cat, eps: [] }; by.set(k, g); out.push(g); }
    g.eps.push({ s: +m[2], e: +m[3], url: c.url, title: c.name }); if (!g.logo && c.logo) g.logo = c.logo;
  }
  for (const g of by.values()) g.eps.sort((x, y) => x.s - y.s || x.e - y.e);
  return out;
}

/* ---------- acesso à lista ---------- */
const netErr = () => new Error('Não foi possível conectar. Confira o endereço. O servidor pode estar offline ou recusar conexões do site. Se a lista for um arquivo, tente carregá-lo como arquivo M3U.');

async function loadXtream({ base, u, p }) {
  const q = (a, ms) => fetch(viaProxy(`${base}/player_api.php?username=${encodeURIComponent(u)}&password=${encodeURIComponent(p)}${a ? '&action=' + a : ''}`), FO(ms))
    .then((r) => { if (!r.ok) throw 0; return r.json(); }).catch(() => { throw netErr(); });
  ST.api = { base, u, p, q };   // já disponível enquanto o catálogo ainda baixa
  const info = await q('');
  if (info?.user_info?.auth != 1) throw new Error('Usuário ou senha incorretos, ou conta inativa.');
  const ext = liveExt(info);   // m3u8 ou ts, conforme os formatos liberados na conta
  const arr = (x) => (Array.isArray(x) ? x : []), opt = (a) => q(a).catch(() => []);
  const [L, M, S, CL, CM, CS] = await Promise.all([q('get_live_streams'), q('get_vod_streams'), q('get_series'), opt('get_live_categories'), opt('get_vod_categories'), opt('get_series_categories')]);
  const eu = encodeURIComponent(u), ep = encodeURIComponent(p), names = (a) => new Map(arr(a).map((x) => [String(x.category_id), x.category_name]));
  const cl = names(CL), cm = names(CM), cs = names(CS);
  return {
    live: arr(L).map((x) => ({ kind: 'live', name: nm(x.name), logo: x.stream_icon, cat: catOf(cl.get(String(x.category_id))), url: `${base}/live/${eu}/${ep}/${x.stream_id}.${ext}` })),
    movie: arr(M).map((x) => ({ kind: 'movie', name: nm(x.name), logo: x.stream_icon, cat: catOf(cm.get(String(x.category_id))), added: +x.added || 0, url: `${base}/movie/${eu}/${ep}/${x.stream_id}.${x.container_extension || 'mp4'}` })),
    series: arr(S).map((x) => ({ kind: 'series', name: nm(x.name), logo: x.cover, cat: catOf(cs.get(String(x.category_id))), added: +x.last_modified || +x.added || 0, sid: x.series_id })),
  };
}
function sortKinds(list) {
  const out = { live: [], movie: [], series: [] };
  for (const c of list) { c.name = nm(c.name); c.kind = c.kind || kindOf(c); c.cat = c.cat || catOf(c.group); out[c.kind].push(c); }
  out.series = groupSeries(out.series);
  return out;
}
const loadM3U = (text) => sortKinds(parseM3U(text));
const ckey = (x) => `cat:${x.base}|${x.u}`;
const total = (it) => it.live.length + it.movie.length + it.series.length;
function apply(items) {
  catIdx = null;
  group24h(items.live);   // canais com "24 horas" no nome vão para a zona Canais 24 horas
  ST.items = items;
  ST.cats = { live: buildCats(items.live, 'live'), movie: buildCats(items.movie, 'movie'), series: buildCats(items.series, 'series') };
}
/* cache=true (só com "Manter conectado"): o catálogo da última vez aparece na hora e é trocado pelo do servidor quando ele responder. */
/* ---------- listas salvas (biblioteca no IndexedDB; a sessão ativa guarda só a referência) ---------- */
const getLists = async () => { const a = await idbGet('lists'); return Array.isArray(a) ? a : []; };
/** Guarda a lista na biblioteca e a marca como ativa. Devolve a sessão já com id. */
async function remember(sess, name) {
  const { lists, entry } = upsert(await getLists(), sess, { id: sess.id, name });
  await idbSet('lists', lists);
  if (sess.mode === 'm') await idbSet('lst:' + entry.id, sess.items);
  const s = { ...sess, id: entry.id };
  await idbSet('session', activeRef(s)); ST.sess = s;
  return s;
}
async function loadList(id) {
  const e = (await getLists()).find((x) => x.id === id);
  if (!e) return null;
  if (e.mode === 'x') return sessOf(e);
  const items = await idbGet('lst:' + id);
  return Array.isArray(items) ? sessOf(e, items) : null;
}
async function dropList(id) {
  const ls = await getLists(), e = ls.find((x) => x.id === id);
  await idbSet('lists', remove(ls, id)); await idbSet('lst:' + id, null);
  if (e?.mode === 'x') await idbSet(ckey(e), null);
}
let cfgMsg = '', adding = null;   // adding: sessão que estava aberta enquanto se adiciona outra lista
async function useList(id) {
  const prev = { s: ST.sess, a: ST.api }, s = await loadList(id);
  if (!s) { cfgMsg = 'Não encontrei essa lista.'; return go('config'); }
  try { await start(s, true); await idbSet('session', activeRef(s)); }
  catch (e) { ST.sess = prev.s; ST.api = prev.a; cfgMsg = 'Não consegui abrir essa lista: ' + (e.message || 'erro de rede'); go('config'); }
}
const ACT = {
  use: useList,
  add() { adding = { s: ST.sess, a: ST.api }; $('#app').hidden = true; $('#auth').hidden = false; $('#cx').hidden = false; $('#keep').checked = true; $('#err').textContent = ''; $('#srv').focus({ preventScroll: true }); },
  async rename(id, name) { await idbSet('lists', rename(await getLists(), id, name)); go('config'); },
  async del(id) {
    await dropList(id);
    if (id !== ST.sess?.id) { cfgMsg = 'Lista removida.'; return go('config'); }
    const rest = await getLists();
    if (rest.length) return useList(rest[0].id);
    await idbSet('session', null); location.reload();
  },
  /* Diagnóstico de conexão: testa conta, um canal (.m3u8 e .ts) e um filme pelo proxy e mostra o que o provedor respondeu (sem usuário nem senha). */
  async diag(say) {
    const L = [], line = (t) => { L.push(t); say(L.join('\n')); };
    const show = (r) => `HTTP ${r.st} · ${r.ms} ms${r.ours ? ' · (resposta do próprio proxy)' : ''}`;
    const run = async (label, url) => {
      if (!url) return line(`${label}: não há item na lista para testar.`);
      try { line(`${label}: ${show(await probe(url, null))}`); } catch (e) { line(`${label}: ${e?.name === 'AbortError' ? 'sem resposta em 12 s' : 'falhou (rede ou CORS)'}`); }
    };
    say('Testando…');
    if (ST.api) {
      try { const u = (await ST.api.q('', 6000)).user_info || {}; line(`Conta: ${u.status || '?'} · telas ${u.active_cons ?? '?'} de ${u.max_connections ?? '?'} · formatos ${(Array.isArray(u.allowed_output_formats) ? u.allowed_output_formats : []).join(', ') || '?'}`); }
      catch { line('Conta: a API do provedor não respondeu pelo proxy.'); }
    }
    const live = ST.items.live.find((x) => x.url), mov = ST.items.movie.find((x) => x.url);
    await run('Canal ao vivo', live?.url);
    if (live && /\.m3u8(\?|$)/i.test(live.url)) await run('Mesmo canal em .ts', live.url.replace(/\.m3u8(\?.*)?$/i, '.ts$1'));
    await run('Filme', mov?.url);
    line('Pronto. Se algo falhou, mande um print desta tela.');
  },
  clearFormats() { try { localStorage.removeItem('asc_fu'); localStorage.removeItem('asc_vd'); } catch { /* sem armazenamento */ } forgetProxy(); cfgMsg = 'Formatos e servidores lembrados foram esquecidos: o site testa de novo em cada canal.'; go('config'); },
  async clearCatalog() { for (const e of await getLists()) if (e.mode === 'x') await idbSet(ckey(e), null); cfgMsg = 'Catálogos salvos apagados. Eles voltam a ser baixados da próxima vez.'; go('config'); },
  async wipe() {
    for (const e of await getLists()) await dropList(e.id);
    await idbSet('lists', []); await idbSet('session', null); await idbSet('fav', null); await idbSet('seen', null); await idbSet('prog', null);
    try { localStorage.removeItem('asc_fu'); localStorage.removeItem('asc_vd'); localStorage.removeItem('asc_cfg'); } catch { /* ok */ }
    location.reload();
  },
};
async function config(m) {
  const msg = cfgMsg; cfgMsg = '';
  const lists = await getLists();
  if (ST.tab !== 'config') return;
  m.replaceChildren(buildConfig({ lists, activeId: ST.sess?.id, msg, act: ACT }));
}

async function start(sess, cache = false) {
  ST.sess = sess;
  $('#auth').hidden = true; $('#app').hidden = false; skeleton();
  const [f, sn, pg] = await Promise.all([idbGet('fav'), idbGet('seen'), idbGet('prog')]);   // juntos: uma espera só, em vez de três em fila
  ST.fav = new Set(Array.isArray(f) ? f : []); ST.seen = new Set(Array.isArray(sn) ? sn : []);
  ST.prog = pg && typeof pg === 'object' ? pg : {};   // onde parou: título -> { t } (filme) ou { s, e, t } (série); nunca o endereço
  if (sess.mode !== 'x') {
    const items = sess.items ? sortKinds(sess.items) : loadM3U(sess.text || '');
    if (!total(items)) throw new Error('Nenhum canal encontrado nesta lista.');
    apply(items); return go('home');
  }
  const old = cache ? await idbGet(ckey(sess)) : null, shown = !!(old?.live && total(old));
  if (shown) { apply(old); go('home'); }
  let items;
  try { items = await loadXtream(sess); } catch (e) { if (shown && !/^Usuário/.test(e.message)) return; throw e; }   // sem rede: fica com o catálogo salvo
  if (!total(items)) { if (shown) return; throw new Error('Nenhum canal encontrado nesta lista.'); }
  if (cache) idbSet(ckey(sess), items);
  apply(items);
  if (!shown || (ST.tab === 'home' && !pl.open)) go('home');
  try { window.requestIdleCallback ? requestIdleCallback(() => player.preload(), { timeout: 4000 }) : setTimeout(() => player.preload(), 1500); } catch { /* sem isso o canal só abre um pouco mais devagar */ }   // baixa hls.js e mpegts.js com a página parada: o 1º canal abre sem esperar
}

/* ---------- interface ---------- */
const art = (c) => {
  const d = h('div', { class: 'art' }, h('span', {}, c.name.slice(0, 2).toUpperCase()));
  if (isImg(c.logo)) { const i = new Image(); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; imgTry(i, c.logo, () => i.remove()); d.append(i); }
  return d;
};
/* Favoritos: guardados só neste navegador, por tipo + nome + categoria (nunca a URL, que leva usuário e senha). */
const fk = (c) => `${c.kind}|${c.name}|${c.cat0 ?? c.cat}`;
const isFav = (c) => ST.fav.has(fk(c));
let onFav = null;
const card = (c) => {
  const star = h('button', { class: 'fav', type: 'button', 'aria-label': 'Favorito: ' + c.name, 'aria-pressed': String(isFav(c)), onclick: () => {
    const k = fk(c); ST.fav.has(k) ? ST.fav.delete(k) : ST.fav.add(k); idbSet('fav', [...ST.fav]);
    star.setAttribute('aria-pressed', String(isFav(c))); star.textContent = isFav(c) ? '★' : '☆'; if (onFav) onFav();
  } }, isFav(c) ? '★' : '☆');
  return h('div', { class: 'cw ' + c.kind }, h('button', { class: 'cardb ' + c.kind, type: 'button', onclick: () => openAny(c) }, art(c), h('b', {}, c.name), c.cat && c.kind !== 'live' ? h('small', {}, catParts(c.cat).label) : '', c.kind === 'live' ? epgBox(c) : ''), star);
};
/* Programação dentro do card do canal ao vivo (só contas Xtream; lista M3U não traz guia): o que passa agora, com barra de progresso, e o que vem depois.
   O guia só é pedido quando o card aparece na tela e é atualizado a cada minuto. */
const cio = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { cio.unobserve(x.target); x.target._fill?.(); } }), { rootMargin: '250px' });
function epgBox(c) {
  const id = ST.api && streamId(c.url); if (!id) return '';
  const nowT = h('span', { class: 'et' }), nowH = h('span', { class: 'eh' }), nxtT = h('span', { class: 'et' }), nxtH = h('span', { class: 'eh' }), bar = h('i', {});
  const rowNow = h('span', { class: 'er now' }, h('em', {}, 'Agora'), nowT, nowH), rowNxt = h('span', { class: 'er' }, h('em', {}, 'Depois'), nxtT, nxtH);
  const box = h('span', { class: 'epg', 'data-id': id }, rowNow, h('span', { class: 'ebar' }, bar), rowNxt);
  box._fill = () => guide(ST.api, id).then((l) => {
    const { now, next } = around(l), at = Date.now();
    nowT.textContent = now ? now.t : (l.length ? 'Sem programa agora' : 'Programação indisponível'); nowH.textContent = now ? `${hhmm(now.a)}–${hhmm(now.b)}` : '';
    bar.style.width = now ? Math.min(100, Math.max(0, ((at - now.a) / (now.b - now.a)) * 100)) + '%' : '0%';
    nxtT.textContent = next ? next.t : '—'; nxtH.textContent = next ? hhmm(next.a) : '';
    box.toggleAttribute('data-has', !!(now || next));
  });
  cio.observe(box); return box;
}
setInterval(() => document.querySelectorAll('.epg').forEach((b) => { const r = b.getBoundingClientRect(); if (b.isConnected && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) b._fill?.(); }), 60000);
const withImg = (a) => a.filter((c) => isImg(c.logo));
const spread = (a, n) => (a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.floor((i * a.length) / n)]));
const row = (k) => {
  const a = ST.items[k].filter((c) => !isAdult(c.cat, c.name)); if (!a.length) return '';   // o Início nunca mostra conteúdo adulto
  const shown = [...withImg(a).slice(0, 24), ...a.filter((c) => !isImg(c.logo))].slice(0, 24);
  return h('section', {}, h('div', { class: 'rowh' }, h('h2', {}, KIND[k]), h('button', { class: 'link', type: 'button', onclick: () => go(k) }, 'Ver tudo')), h('div', { class: 'rail' }, ...shown.map(card)));
};
let heroTimer = 0;
const HERO_MS = 8000;   // tempo de cada indicação na tela
const synCache = new Map();
/* Sinopse (só contas Xtream): o servidor responde com o resumo do filme/série. Lista M3U não tem esse dado. */
async function synopsis(c) {
  const k = c.kind + '|' + (c.sid || c.url);
  if (synCache.has(k)) return synCache.get(k);
  const id = c.kind === 'series' ? c.sid : /\/movie\/[^/]+\/[^/]+\/(\d+)\./i.exec(c.url || '')?.[1];
  let out = null;
  if (ST.api && id) {
    const r = await ST.api.q(c.kind === 'series' ? `get_series_info&series_id=${id}` : `get_vod_info&vod_id=${id}`, 10000), i = r?.info || {};
    out = { plot: String(i.plot || i.description || '').slice(0, 1500), meta: [i.genre, String(i.releasedate || i.releaseDate || '').slice(0, 4), +i.rating ? '★ ' + i.rating : '', i.duration].filter(Boolean).join(' · ') };
  }
  synCache.set(k, out); return out;
}
const openAny = (c) => (c.kind === 'live' ? open(c) : showInfo(c));   // filme e série abrem o pop-up primeiro; canal ao vivo vai direto
const firstEp = (list) => { const a = [...list].sort((x, y) => x.s - y.s || x.e - y.e); return a.find((x) => x.s > 0) || a[0]; };
async function showInfo(c) {
  const d = $('#sn'), name = nm(c.name), g = ST.prog?.[fk(c)], series = c.kind === 'series', img = $('#sni'), btn = $('#sng');
  $('#snt').textContent = name; $('#snm').textContent = c.cat ? catParts(c.cat).label : ''; $('#snp').textContent = 'Carregando sinopse…';
  img.hidden = !isImg(c.logo); if (isImg(c.logo)) imgTry(img, c.logo, () => { img.hidden = true; });
  btn.disabled = false;
  btn.textContent = series ? (g ? `Continuar · T${g.s} E${g.e}${g.t ? ' · ' + clock(g.t) : ''}` : 'Começar') : g ? `Continuar · ${clock(g.t)}` : 'Assistir';
  $('#sne').hidden = !series; $('#sne').onclick = () => { d.close(); open(c); };
  btn.onclick = async () => {
    if (!series) { d.close(); return open(c, g?.t || 0); }
    btn.disabled = true;
    try {
      const list = await epList(c), e = (g && list.find((x) => x.s === g.s && x.e === g.e)) || firstEp(list);
      if (!e) throw new Error('sem episódios');
      d.close(); curCat = c.cat || ''; playEp(c, list, e, e.s === g?.s && e.e === g?.e ? g.t : 0);
    } catch { btn.disabled = false; $('#snm').textContent = 'Não foi possível carregar os episódios. Tente de novo.'; }
  };
  d.showModal();
  const s = await synopsis(c).catch(() => null);
  if (!d.open || $('#snt').textContent !== name) return;
  if (s?.meta) $('#snm').textContent = s.meta;
  $('#snp').textContent = s?.plot || 'Sinopse não disponível para este título.';
}
$('#snx').onclick = () => $('#sn').close();
$('#sn').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });   // clique fora do card (no fundo escuro) fecha
/* Banner do Início: os 10 filmes e as 10 séries mais novos (lançamentos primeiro), sem conteúdo adulto, passando sozinhos. */
function hero() {
  clearInterval(heroTimer);
  const has = (c) => isImg(c.logo), m = featured(ST.items.movie, 10, has), s = featured(ST.items.series, 10, has), f = [];
  for (let i = 0; i < 10; i++) { if (m[i]) f.push(m[i]); if (s[i]) f.push(s[i]); }
  if (!f.length) return '';
  const rail = h('div', { class: 'slides', tabindex: '0', 'aria-label': 'Lançamentos de filmes e séries' }, ...f.map((c) => {
    const bg = h('div', { class: 'bg' }); bg.style.backgroundImage = `url(${JSON.stringify(imgSrc(c.logo))})`;
    const p = new Image(); p.className = 'pst'; p.alt = ''; p.referrerPolicy = 'no-referrer'; imgTry(p, c.logo, () => p.remove());
    return h('article', { class: 'slide', onclick: () => showInfo(c) }, bg, h('div', { class: 'sc' }, h('span', { class: 'kind' }, 'Lançamento · ' + (c.kind === 'series' ? 'Série' : 'Filme')), h('h2', {}, c.name), c.cat ? h('p', { class: 'cat' }, catParts(c.cat).label) : '',
      h('div', { class: 'acts' },
        h('button', { class: 'btn', type: 'button', onclick: (e) => { e.stopPropagation(); showInfo(c); } }, c.kind === 'series' ? 'Ver episódios' : 'Assistir'),
        h('button', { class: 'btn ghost', type: 'button', onclick: (e) => { e.stopPropagation(); showInfo(c); } }, 'Sinopse'))), p);
  }));
  const n = h('span', {}, `1 de ${f.length}`), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const at = () => Math.round(rail.scrollLeft / rail.clientWidth);
  const to = (i) => rail.scrollTo({ left: ((i + f.length) % f.length) * rail.clientWidth, behavior: calm ? 'auto' : 'smooth' });
  rail.addEventListener('scroll', () => { n.textContent = `${at() + 1} de ${f.length}`; });
  /* Passa sozinho a cada HERO_MS, mesmo com o mouse em cima. Só espera enquanto o player ou a sinopse estão abertos; quem mexe (setas, arrastar) ganha um novo tempo cheio. */
  const arm = () => { clearInterval(heroTimer); heroTimer = setInterval(() => { if (!rail.isConnected) clearInterval(heroTimer); else if (!pl.open && !$('#sn').open && !document.hidden) to(at() + 1); }, HERO_MS); };
  arm(); rail.addEventListener('pointerdown', arm);
  return h('section', { class: 'hero' }, rail, h('div', { class: 'hc glass' }, n, h('button', { type: 'button', 'aria-label': 'Anterior', onclick: () => { to(at() - 1); arm(); } }, '‹'), h('button', { type: 'button', 'aria-label': 'Próximo', onclick: () => { to(at() + 1); arm(); } }, '›')));
}
function skeleton() {
  const sk = (live) => h('section', {}, h('div', { class: 'skel sk-title' }), h('div', { class: 'rail' }, ...Array.from({ length: 8 }, () => h('div', { class: 'skel' + (live ? ' live' : '') }))));
  $('#main').replaceChildren(h('div', { class: 'skwrap', role: 'status', 'aria-label': 'Carregando sua lista' }, h('div', { class: 'skel sk-hero' }), sk(true), sk(false), sk(false)));
}

const favRow = () => {
  const a = Object.values(ST.items).flat().filter(isFav).slice(0, 24); if (!a.length) return '';
  return h('section', {}, h('div', { class: 'rowh' }, h('h2', {}, 'Favoritos')), h('div', { class: 'rail' }, ...a.map(card)));
};
/* Itens de TV ao vivo de uma seção (ex.: "Jogos do dia"). */
const secItems = (tab, name) => { const g = ST.cats[tab]?.find((x) => x.name === name); if (!g) return []; const set = new Set(g.cats.map((x) => x.cat)); return ST.items[tab].filter((c) => set.has(c.cat)); };
const secRow = (name) => {
  const a = secItems('live', name); if (!a.length) return '';
  return h('section', {}, h('div', { class: 'rowh' }, h('h2', {}, name), h('button', { class: 'link', type: 'button', onclick: () => go('live', 'sec:' + name) }, 'Ver tudo')), h('div', { class: 'rail' }, ...a.slice(0, 24).map(card)));
};
const fmt = (x) => x.toLocaleString('pt-BR');
/* Início: atalhos de 1 toque para os assuntos da TV ao vivo (Jogos do dia, Canais 24 horas...). */
const jump = () => {
  const g = (ST.cats.live || []).filter((x) => x.name !== 'Adultos'); if (!g.length) return '';
  return h('section', {}, h('div', { class: 'rowh' }, h('h2', {}, 'TV ao vivo por assunto')),
    h('div', { class: 'quick', role: 'group', 'aria-label': 'Assuntos da TV ao vivo' }, ...g.map((x) => h('button', { class: 'chip', type: 'button', onclick: () => go('live', 'sec:' + x.name) }, x.name, h('i', {}, fmt(x.count))))));
};

function go(tab, start = '') {
  ST.tab = tab; clearInterval(heroTimer); onFav = null;
  document.querySelectorAll('#nav [data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab));
  const m = $('#main'); m.className = tab; scrollTo({ top: 0, behavior: 'instant' });
  if (tab === 'config') { config(m); return; }
  if (tab === 'home') {
    const jg = secRow('Jogos do dia'), ab = secRow('Canais abertos'), es = secRow('Esportes'), rows = [hero(), favRow(), row('movie'), row('series'), jump(), jg, ab, es];
    if (ST.items.live.length && !jg && !ab && !es) rows.push(row('live'));   // lista sem essas seções: mostra a TV ao vivo inteira
    return m.replaceChildren(...rows);
  }
  browse(tab, start, m);
}

/* Abas TV ao vivo / Filmes / Séries. Tudo à mão, sem janela: linha 1 = assuntos (pastas, ex.: "Canais 24 horas"); ao escolher um,
   a linha 2 mostra as categorias dele (ex.: Filmes, Séries, Desenhos) e a lista já vem separada por categoria. A busca acha itens e categorias. */
function browse(tab, start, m) {
  const all = ST.items[tab], groups = ST.cats[tab] || [], LIM = 12;
  let q = '', cat = start, n = 60, rails = 6, wide = false, idx = null;
  if (cat.startsWith('sec:') && !groups.some((g) => 'sec:' + g.name === cat)) cat = '';
  const sets = new Map(), setOf = (name) => sets.get(name) || sets.set(name, new Set((groups.find((x) => x.name === name)?.cats || []).map((x) => x.cat))).get(name);
  const byCat = () => { if (!idx) { idx = new Map(); for (const c of all) (idx.get(c.cat) || idx.set(c.cat, []).get(c.cat)).push(c); } return idx; };
  const secOf = () => (cat.startsWith('sec:') ? groups.find((g) => 'sec:' + g.name === cat) : cat && cat !== '__fav' ? groups.find((g) => g.cats.some((x) => x.cat === cat)) : null);
  const nameOf = () => {
    if (!cat) return 'Todos'; if (cat === '__fav') return 'Favoritos';
    const g = secOf(); if (cat.startsWith('sec:')) return g.name;
    return `${g ? g.name + ' › ' : ''}${g?.cats.find((x) => x.cat === cat)?.label || catParts(cat).label}`;
  };
  const secs = h('div', { class: 'quick', role: 'group', 'aria-label': 'Assuntos' }), subs = h('div', { class: 'subs', role: 'group', hidden: '' }), sugg = h('div', { class: 'subs', role: 'group', 'aria-label': 'Categorias encontradas', hidden: '' });
  const dockBox = h('div', { class: 'dock' }, secs, subs, sugg), view = h('div', { class: 'view' });
  const info = h('p', { class: 'muted', role: 'status' }), more = h('button', { class: 'btn ghost', type: 'button', hidden: '', onclick: () => { n += 60; rails += 6; fill(true); } }, 'Mostrar mais');
  /* refaz a barra de categorias sem perder o foco do teclado */
  const keep = (fn) => { const k = document.activeElement?.dataset?.k, was = k && dockBox.contains(document.activeElement); fn(); if (was) [...dockBox.querySelectorAll('button')].find((b) => b.dataset.k === k)?.focus({ preventScroll: true }); };
  const pick = (val) => { cat = val; n = 60; rails = 6; q = ''; s.value = ''; keep(dock); fill(); };
  const chip = (label, val, count, key, o = {}) => h('button', { class: 'chip' + (o.sub ? ' sub' : ''), type: 'button', 'data-k': key, 'aria-pressed': String(o.on ?? val === cat), ...(o.within ? { 'data-in': '', 'aria-current': 'true' } : {}), onclick: () => pick(val) },
    label, o.tag ? h('small', {}, o.tag) : '', h('i', {}, fmt(count)));
  function dock() {
    const sec = secOf();
    secs.replaceChildren(chip('Todos', '', all.length, 's:all'), chip('★ Favoritos', '__fav', all.filter(isFav).length, 's:fav'),
      ...groups.map((g) => chip(g.name, 'sec:' + g.name, g.count, 's:' + g.name, { within: sec === g && cat !== 'sec:' + g.name })));
    if (sec && sec.cats.length > 1) {
      const sel = sec.cats.findIndex((x) => x.cat === cat), list = sec.cats.filter((x, i) => wide || i < LIM || i === sel);
      subs.setAttribute('aria-label', `Categorias de ${sec.name}`);
      subs.replaceChildren(h('span', { class: 'cap' }, sec.name), chip('Todas', 'sec:' + sec.name, sec.count, 'c:all', { sub: true }),
        ...list.map((x) => chip(x.label, x.cat, x.count, 'c:' + x.cat, { sub: true, tag: x.prefix })),
        ...(sec.cats.length > LIM ? [h('button', { class: 'chip sub tog', type: 'button', 'data-k': 'c:tog', 'aria-expanded': String(wide), onclick: () => { wide = !wide; keep(dock); } }, wide ? 'Ver menos' : `Mais ${sec.cats.length - list.length} categorias`)] : []));
      subs.hidden = false;
    } else subs.hidden = true;
    dockBox.classList.toggle('wide', wide && !subs.hidden);   // lista toda aberta: a barra deixa de ficar grudada no topo
  }
  function suggest() {   // busca: além dos itens, oferece as categorias com esse nome
    const hit = q ? groups.flatMap((g) => g.cats.filter((x) => `${x.label} ${x.cat}`.toLowerCase().includes(q)).map((x) => ({ ...x, sec: g.name }))).slice(0, 8) : [];
    sugg.replaceChildren(...(hit.length ? [h('span', { class: 'cap' }, 'Categorias'), ...hit.map((x) => chip(x.label, x.cat, x.count, 'g:' + x.cat, { sub: true, on: false, tag: x.sec }))] : []));
    sugg.hidden = !hit.length;
  }
  const rail = (x) => h('section', {}, h('div', { class: 'rowh' }, h('h2', {}, x.label, x.prefix ? h('small', { class: 'pfx' }, x.prefix) : ''),
    h('button', { class: 'link', type: 'button', onclick: () => { pick(x.cat); dockBox.scrollIntoView({ block: 'start', behavior: behavior() }); } }, `Ver tudo · ${fmt(x.count)}`)), h('div', { class: 'rail ' + tab }, ...(byCat().get(x.cat) || []).slice(0, 24).map(card)));
  function fill(grow = false) {   // grow: veio do "Mostrar mais", então só acrescenta o que falta
    suggest();
    const sec = secOf();
    if (!q && sec && cat === 'sec:' + sec.name && sec.cats.length > 1) {   // assunto com várias categorias: uma fileira por categoria
      const part = sec.cats.slice(grow ? rails - 6 : 0, rails).map(rail);
      grow ? view.append(...part) : view.replaceChildren(...part);
      more.textContent = 'Mostrar mais categorias'; more.hidden = sec.cats.length <= rails;
      info.textContent = `${fmt(sec.cats.length)} categorias, ${fmt(sec.count)} itens em ${sec.name}`;
      return;
    }
    const v = q ? all.filter((c) => (c._n ??= c.name.toLowerCase()).includes(q)) : cat === '__fav' ? all.filter(isFav) : cat.startsWith('sec:') ? all.filter((c) => setOf(cat.slice(4)).has(c.cat)) : cat ? byCat().get(cat) || [] : all;
    const grid = grow && view.firstElementChild?.classList.contains('grid') ? view.firstElementChild : null;
    if (grid) grid.append(...v.slice(n - 60, n).map(card));
    else view.replaceChildren(v.length ? h('div', { class: 'grid ' + tab }, ...v.slice(0, n).map(card)) : h('p', { class: 'empty' }, cat === '__fav' && !q ? 'Você ainda não marcou favoritos. Toque na estrela de um item.' : all.length ? 'Nada encontrado. Troque a categoria ou a busca.' : `Sua lista não tem itens em ${KIND[tab]}.`));
    more.textContent = 'Mostrar mais'; more.hidden = v.length <= n;
    info.textContent = v.length ? `${fmt(Math.min(n, v.length))} de ${fmt(v.length)}${q ? ` para “${q}” (em todas as categorias)` : ` em ${nameOf()}`}` : '';
  }
  onFav = () => { keep(dock); if (cat === '__fav') fill(); };
  let t; const s = h('input', { type: 'search', placeholder: `Buscar em ${KIND[tab]}`, 'aria-label': `Buscar em ${KIND[tab]}`, oninput: (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim().toLowerCase(); n = 60; fill(); }, 150); } });
  m.replaceChildren(h('h1', {}, KIND[tab]), h('div', { class: 'results' }, h('div', { class: 'toolbar' }, s), dockBox, info, view, more));
  dock(); fill();
}

/* ---------- reprodução ---------- */
const pl = $('#pl'), ov = $('#ov'), ovt = $('#ovt'), ova = $('#ova'), video = $('#video'), dbg = $('#dbg'), dei = createDeinterlacer(video, $('#dei'));
/* say(texto, erro?, botões?): o aviso sobre o vídeo; os botões (opcionais) aparecem embaixo do texto. */
const say = (t, e = false, acts = null) => { ovt.textContent = t; ov.classList.toggle('e', e); ova.replaceChildren(...(acts || [])); ova.hidden = !acts; ov.hidden = !t; };
const CODEC = 'O navegador não consegue tocar este formato ou codec (comum em .mkv/.avi com áudio AC3/DTS ou vídeo HEVC/H.265, que é o caso de muitos canais 4K). Tente outro item ou outro navegador.';
/* Quando nada toca, pergunta ao servidor (pelo proxy) o que acontece e explica o motivo real. */
async function probe(url, outer) {   // outer: cancela junto quando o usuário troca de canal (senão a consulta fica segurando uma tela no provedor)
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 12000);
  if (outer) { if (outer.aborted) ac.abort(); else outer.addEventListener('abort', () => ac.abort(), { once: true }); }
  try {
    const t0 = performance.now();
    const r = await fetch(viaProxy(url, { v: /\/(movie|series)\//i.test(url) }), { headers: { Range: 'bytes=0-1' }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ac.signal });
    const st = r.status, out = {
      st, ms: Math.round(performance.now() - t0), trace: r.headers.get('x-asc-trace') || '', via: r.headers.get('x-asc-ua') || '', host: r.headers.get('x-asc-final') || '', hops: r.headers.get('x-asc-hops') || '', ours: r.headers.get('x-asc-error') === '1', ct: (r.headers.get('content-type') || '').split(';')[0],
      sandbox: (r.headers.get('content-security-policy') || '').includes('sandbox'), txt: st >= 400 ? (await r.text()).slice(0, 80) : '',
    };
    try { await r.body?.cancel(); } catch { /* ok */ }
    return out;
  } finally { clearTimeout(timer); }
}
/* Em recusa 401/403, consulta a conta (Xtream) para saber se venceu, se foi desativada ou se estourou o limite de telas. */
async function accountWhy() {
  if (!ST.api) return '';
  try { return accountProblem(await ST.api.q('', 5000)); } catch { return ''; }
}
/* Devolve { m: mensagem, retry: vale tentar de novo sozinho? } */
const LEARNED = 'Este servidor não deixa o navegador falar direto (CORS). Passando a usar o proxy do site…';
let lastTrace = '';   // rastro dos saltos do último teste (servidor:status), só para o técnico/mensagem
async function diagnose(url, title, err, outer, kind) {
  lastTrace = '';
  const d0 = await diagnose0(url, title, err, outer);
  if (d0 === LEARNED) return { m: d0, now: true, nf: false, vnf: false, denied: false, retry: 0 };
  const d = d0;
  const denied = /HTTP (401|403|461)\b/.test(d), slot = d.startsWith('Limite de telas');
  /* recusa (403) com a conta em dia costuma ser o provedor ainda segurando a tela do canal anterior: vale uma nova tentativa */
  const nf = kind === 'live' && /\(HTTP 404\)/.test(d);   // canal ao vivo 404: costuma ser canal ainda ligando no provedor; vale mais uma tentativa
  const vnf = kind !== 'live' && /\(HTTP 404\)/.test(d);   // filme/série 404: o endereço montado pela API pode não ser o que o servidor entrega; procura na lista dele
  return { m: d, nf, vnf, denied: denied && !/venceu|desativada|bloqueada|vencida/.test(d), retry: slot ? 2 : (denied && !/venceu|desativada|bloqueada|vencida/.test(d)) || nf ? 1 : 0 };
}
async function diagnose0(url, title, err, outer) {
  const codec = err?.code === 4 || err?.name === 'NotSupportedError';   // atenção: o navegador também usa o código 4 quando o servidor responde erro HTTP
  const viaP = /^http:\/\//i.test(url), alt = url.replace(/\.m3u8?(\?.*)?$/i, '.ts$1');
  try {
    let r = await probe(url, outer);
    if (r.st >= 400 && alt !== url) { const r2 = await probe(alt, outer).catch(() => null); if (r2 && r2.st < 400) r = r2; }   // canal ao vivo: o .ts pode estar liberado quando o .m3u8 não
    const { st, ours, ct, sandbox, txt } = r;
    lastTrace = r.trace || '';
    const vod = /\/(movie|series)\//i.test(url);
    if (viaP && !ours && !sandbox) return 'Este endereço é http:// e o site não tem o proxy. Sem ele o navegador bloqueia o canal. Hospedagens só de arquivos, como o GitHub Pages, não têm proxy.';
    if (ours && st === 403) return `O proxy recusou a chamada (${txt}). Atualize a página (Ctrl+F5) ou tente outro navegador.`;
    if (ours && st === 502) return 'O proxy do site não conseguiu falar com o servidor do canal. Ele pode estar offline ou bloquear o endereço do servidor do site (comum em provedores IPTV).';
    if (st === 401 || st === 403) {
      return (await accountWhy())
        || (vod ? `O servidor de filmes e séries recusou o acesso do site (HTTP ${st}). A conta está em dia e os canais abrem, então esse servidor só aceita o seu aparelho. Para filmes e séries, use o app ASC no TX9 ou no celular.`
          : viaP ? `O provedor recusou o acesso (HTTP ${st}) quando o site pediu pelo proxy. A conta parece em dia e sem excesso de telas, então o provedor deve bloquear o endereço do servidor do site. Se ele tiver endereço https://, entre com esse endereço. Ou use o app ASC no TX9 ou no celular.`
          : `O provedor recusou o acesso (HTTP ${st}). A conta parece em dia. Pergunte ao provedor se este canal e este formato estão liberados.`);
    }
    if (st === 404 && vod) return `O servidor de filmes e séries não achou este arquivo no endereço montado pela API (HTTP 404).`;
    if (st === 404) return 'O provedor respondeu que não encontrou este canal (HTTP 404). A lista pode estar desatualizada.';
    if (st >= 400) return `O provedor respondeu HTTP ${st}${txt ? ' — ' + txt : ''}.`;
    if (codec) return CODEC;
    return `O servidor respondeu (HTTP ${st}, ${ct || 'sem tipo'}), mas o navegador não conseguiu tocar. ${/4k|hevc|h\.?265/i.test(title) ? 'Canais 4K costumam usar HEVC/H.265, que muitos navegadores não decodificam.' : 'O formato ou codec pode não ser suportado.'}`;
  } catch (e) {
    if (e?.name !== 'AbortError' && !viaP && learnProxy(url)) return LEARNED;   // o navegador não conseguiu falar direto (CORS): passa a usar o proxy e tenta de novo
    return e?.name === 'AbortError' ? 'O servidor do canal demorou demais para responder (mais de 12 s). Provavelmente está fora do ar.'
      : viaP ? 'Não foi possível falar com o proxy do site. Confira a conexão e se o site está no ar.'
      : 'O servidor do canal não aceitou o acesso direto do navegador (CORS) nem pelo proxy, ou está offline.';
  }
}
let playId = 0, curCat = '', probeAc = null;
const ZAP_MS = 350;   // passar canais rápido: só vai ao provedor quando o usuário para num canal por 0,35 s
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* Antes de tocar, confere no provedor se há tela livre. Se a tela anterior (ou a conexão extra que o navegador abre num filme)
   ainda não foi liberada, espera até ~20 s em vez de falhar. */
async function waitSlot(id) {
  if (!ST.api) return true;
  for (let k = 0; k < 5; k++) {
    let u; try { u = (await ST.api.q('', 3000)).user_info || {}; } catch { return true; }   // a checagem nunca pode prender o canal: 3 s e segue
    const max = Number(u.max_connections) || 0, act = Number(u.active_cons) || 0;
    if (!max || act < max) return true;
    if (id !== playId || !pl.open) return false;
    say(`Aguardando o provedor liberar a tela anterior (${act} de ${max} em uso)…`);
    await sleep(3000);
    if (id !== playId || !pl.open) return false;
  }
  return true;   // esperou bastante: tenta mesmo assim
}
async function play(title, url, kind, tries = 0, fromList = false) {
  const id = ++playId, live = kind === 'live', slow = live && isLoop(title, curCat);   // canal 24 h / adulto: abre pelo .ts, espera mais, reconecta sozinho
  dei.set(kind === 'live' && cfg().deint === 'on');   // 'Automático' liga quando o player detectar pente (onInterlaced)
  player.stop(video); player.release();   // solta o vídeo anterior ANTES de esperar o provedor liberar a tela (senão o site espera por uma tela que ele mesmo segura)
  probeAc?.abort(); const pac = probeAc = new AbortController();   // as consultas do canal anterior param junto
  $('#plt').textContent = title; pl.dataset.k = kind; say('Carregando…'); if (!pl.open) { pl.showModal(); wake(); document.documentElement.classList.add('playing'); if (cfg().dbg && dbg.hidden) dbgToggle(); }
  /* Canal ao vivo na 1ª tentativa: sem checagem de tela antes (era uma ida e volta ao provedor a cada canal; se faltar tela, a repetição abaixo trata).
     Filme/série e novas tentativas: confere se há tela livre. */
  if (live && tries === 0) await sleep(ZAP_MS); else if (!(await waitSlot(id))) return;
  if (id !== playId || !pl.open) return;
  say('Carregando…');
  const fail = (e) => (id !== playId || !pl.open ? Promise.resolve() : diagnose(url, title, e, pac.signal, kind)).then(async (dg) => {
    if (!dg) return;
    if (dg.now && tries === 0) { say(dg.m); return play(title, url, kind, 1, true); }   // o endereço agora sai pelo proxy (viaProxy já sabe)
    const { m, denied, vnf } = dg, retry = slow && dg.nf ? 0 : dg.retry;   // canal lento: o proxy e o player já esperaram bastante
    if (id !== playId || !pl.open) return;
    if ((denied || vnf) && kind !== 'live' && !fromList && ST.api) {   // como o DESK: o endereço certo do filme/episódio é o que o servidor lista no get.php
      say(vnf ? 'O servidor não achou o arquivo pelo endereço montado pela API. Procurando o endereço na lista dele (até 25 s)…' : 'O servidor recusou o endereço montado pela API. Procurando o endereço na lista dele (até 25 s)…');
      const u2 = await findInList(ST.api, url);
      if (id !== playId || !pl.open) return;
      if (u2 && u2 !== url) return play(title, u2, kind, 0, true);
    }
    if (tries < retry) {
      const sec = retry === 2 ? 8 : 4;
      say(`${m} Tentando de novo em ${sec} segundos…`, true);
      setTimeout(() => { if (id === playId && pl.open) play(title, url, kind, tries + 1, true); }, sec * 1000);   // true: a lista do servidor já foi procurada, não repete (era a maior espera)
    } else say(m, true, live ? [h('button', { class: 'btn', type: 'button', onclick: () => play(title, url, kind) }, 'Tentar de novo'), ...($('#pln').hidden ? [] : [h('button', { class: 'btn ghost', type: 'button', onclick: () => stepTo(1) }, 'Próximo canal ›')])] : null);
  });
  player.play(video, url, fail, kind, { slow, onStatus: (t) => { if (id === playId && pl.open) say(t); }, onInterlaced: () => { if (id === playId && cfg().deint === 'auto') dei.set(true); } }).catch(fail);
}
video.addEventListener('playing', () => say(''));
video.addEventListener('waiting', () => say('Carregando…'));
pl.addEventListener('close', () => { shut(); clearInterval(gT); clearTimeout(idleT); pl.classList.remove('idle'); pausedAt = 0; SER = null; document.documentElement.classList.remove('playing'); dei.set(false); playId++; probeAc?.abort(); player.stop(video); player.release(); dbg.hidden = true; clearInterval(dbgT); });   // release: o proxy cancela o que sobrou e o provedor libera a tela
$('#plx').onclick = () => pl.close();
if (pl.requestFullscreen) $('#plf').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else pl.requestFullscreen().catch(() => {}); }; else $('#plf').hidden = true;   // tela cheia da janela toda (a nativa do vídeo pegaria só o vídeo, sem o desentrelaçador)
/* Detalhes da reprodução (toque no título do canal, ou tecla i): para medir se o canal está rodando liso. */
let dbgT = 0;
const dbgDraw = () => {
  const i = player.info(video);
  dbg.textContent = i ? `Formato: ${i.m}\nImagem: ${i.vw}x${i.vh}${i.fps ? ` · ${i.fps.toFixed(0)} fps` : ''}${i.codec ? ` · ${i.codec}` : ''}\nPente (entrelaçado): ${i.comb == null ? 'medindo…' : i.comb.toFixed(1) + '% das linhas'}${i.interlaced ? ' → entrelaçado' : ''}${dei.active ? ' · desentrelaçador ligado' : dei.failed ? ' · desentrelaçador desligado (o aparelho não acompanhou)' : ''}\nEstoque à frente: ${i.ahead.toFixed(1)} s${i.target ? ` (alvo ${i.target} s${i.hold ? ', juntando…' : ''})` : ''}\nDownload: ${i.mbps == null ? '—' : i.mbps.toFixed(1) + ' Mbit/s'}\nVelocidade: ${i.rate.toFixed(2)}x\nTravadas: ${i.stalls}\nReconexões: ${i.recon}\nQuadros perdidos: ${i.dropped} de ${i.total}` : 'Sem reprodução.';
};
const dbgToggle = () => { dbg.hidden = !dbg.hidden; clearInterval(dbgT); if (!dbg.hidden) { dbgDraw(); dbgT = setInterval(() => { if (dbg.hidden || !pl.open) clearInterval(dbgT); else dbgDraw(); }, 1000); } };
pl.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key, onUi = e.target.closest?.('button,input,summary');
  if (k === 'i' || k === 'I') dbgToggle();
  else if (k === ' ' && !onUi) { e.preventDefault(); toggle(); }
  else if ((k === 'ArrowLeft' || k === 'ArrowRight') && NOW?.kind !== 'live' && !onUi) video.currentTime += k === 'ArrowLeft' ? -10 : 10;
});
/* Série: o que já foi visto fica só neste navegador (série + temporada + episódio; nunca o endereço, que leva usuário e senha). */
let SER = null;   // série tocando: { c, list, cur }
let RESUME = 0, armed = false, lastSave = 0;   // RESUME: segundo onde o próximo vídeo começa; armed: só grava depois que o vídeo atual carregou (evita gravar o tempo do vídeo anterior)
video.addEventListener('loadedmetadata', () => { armed = true; lastSave = 0; if (RESUME > 0 && video.duration > RESUME + 5) video.currentTime = RESUME; RESUME = 0; });   // shortcut: se o 1º método de reprodução falhar depois dos metadados, a retomada se perde; quando virar problema, guardar RESUME até o 'playing'
function saveProg(force) {
  const c = SER?.c || NOW, d = video.duration, t = video.currentTime;
  if (!armed || !c || c.kind === 'live' || !(d > 0) || !isFinite(d) || t < 10 || (!force && Math.abs(t - lastSave) < 5)) return;
  lastSave = t; ST.prog ||= {}; const k = fk(c);
  if (SER) {   // série: passou de 90% = aponta para o próximo episódio; sem próximo, zera
    const n = SER.list[SER.list.indexOf(SER.cur) + 1];
    if (t > d * 0.9) { if (n) ST.prog[k] = { s: n.s, e: n.e, t: 0 }; else delete ST.prog[k]; } else ST.prog[k] = { s: SER.cur.s, e: SER.cur.e, t: Math.floor(t) };
  } else if (t > d * 0.95) delete ST.prog[k]; else ST.prog[k] = { t: Math.floor(t) };
  idbSet('prog', ST.prog);
}
video.addEventListener('pause', () => saveProg(true));
const sk = (c, e) => `${c.name}|${e.s}|${e.e}`;
const markSeen = () => { const k = SER && sk(SER.c, SER.cur); if (k && !ST.seen.has(k)) { ST.seen.add(k); idbSet('seen', [...ST.seen]); } };
/* Episódio: dourado = já assistido, laranja = o que está passando, sem cor = ainda não viu. */
const epBtn = (c, list, e) => {
  const cur = SER?.cur === e, seen = ST.seen.has(sk(c, e));
  return h('button', { type: 'button', class: cur ? 'cur' : seen ? 'seen' : '', onclick: () => { $('#ep').close(); shut(); playEp(c, list, e); } },
    `E${e.e} — ${e.title || 'Episódio'}`, cur ? h('small', {}, 'episódio atual') : seen ? h('small', {}, 'já assistido') : '');
};
const seasons = (list) => { const m = new Map(); for (const e of list) (m.get(e.s) || m.set(e.s, []).get(e.s)).push(e); return m; };
function showEps(c, list) {
  $('#epl').replaceChildren(...(list.length ? [...seasons(list)].flatMap(([s, eps]) => [h('h3', {}, `Temporada ${s}`), h('div', { class: 'eps' }, ...eps.map((e) => epBtn(c, list, e)))]) : [h('p', {}, 'Nenhum episódio disponível.')]));
}
function playEp(c, list, e, t = 0) { RESUME = t; armed = false; SER = { c, list, cur: e }; NOW = c; showGuide(c); navBtns(); play(c.name, e.url, 'series'); $('#pls').textContent = `Temporada ${e.s} · Episódio ${e.e}${e.title && e.title !== c.name ? ' — ' + e.title : ''}`; }
/* Anterior/Próximo: os itens da mesma categoria, na ordem da lista (TV ao vivo e filmes); em série, o episódio anterior/seguinte. */
const peers = (c) => {
  if (!catIdx) { catIdx = {}; for (const k of ['live', 'movie']) { const m = new Map(); for (const x of ST.items[k]) (m.get(x.cat) || m.set(x.cat, []).get(x.cat)).push(x); catIdx[k] = m; } }
  return catIdx[c.kind]?.get(c.cat) || [];
};
const stepTo = (d) => {
  if (SER) { const n = SER.list[SER.list.indexOf(SER.cur) + d]; return n && playEp(SER.c, SER.list, n); }
  if (!NOW) return; const a = peers(NOW), i = a.indexOf(NOW); if (a.length > 1 && i > -1) open(a[(i + d + a.length) % a.length]);
};
$('#plp').onclick = () => stepTo(-1); $('#pln').onclick = () => stepTo(1);
/* Anterior/Próximo e a aba do menu lateral só aparecem quando servem (canal ao vivo e série têm menu; filme não). */
const navBtns = () => { const n = SER ? SER.list.length : NOW ? peers(NOW).length : 0; $('#plp').hidden = $('#pln').hidden = n < 2; edge.toggleAttribute('data-menu', !!(NOW && (NOW.kind === 'live' || SER))); };

/* TV ao vivo: o que passa agora e o que vem depois (só contas Xtream; lista M3U não traz guia). Atualiza a cada minuto. */
let gT = 0;
function showGuide(c) {
  clearInterval(gT); $('#pls').textContent = ''; $('#plg').hidden = true;
  const id = ST.api && streamId(c.url); if (!id) return;
  const seg = (lab, x, t) => [h('b', {}, lab + ' '), x.t + ' ', h('i', {}, t)];
  const draw = async () => {
    const { now, next } = around(await guide(ST.api, id)); if (NOW !== c) return;
    const parts = [now && seg('Agora', now, `${hhmm(now.a)}–${hhmm(now.b)}`), next && seg('Depois', next, `às ${hhmm(next.a)}`)].filter(Boolean);
    $('#pls').textContent = now ? now.t : ''; $('#plg').replaceChildren(...parts.flatMap((x, i) => (i ? ['  ·  ', ...x] : x))); $('#plg').hidden = !parts.length;
  };
  draw(); gT = setInterval(draw, 60000);
}

/* Grade de vidro (botão no topo): canal ao vivo = assunto → categoria → canais; série = temporadas → episódios. Cada escolha abre uma coluna ao lado; o vídeo segue passando por trás. */
const pg = $('#pg'), edge = $('#plm'), fills = new WeakMap();
let io = null;
const drawerOpen = () => pl.hasAttribute('data-g');
function shut() { pl.removeAttribute('data-g'); pg.inert = true; edge.setAttribute('aria-expanded', 'false'); }
const show = (level, nodes, cls = '') => { while (pg.children.length > level) pg.lastChild.remove(); pg.append(h('div', { class: 'pc ' + cls }, ...nodes)); pg.scrollLeft = pg.scrollWidth; };
/* Linha com seta ›: ao clicar, abre ao lado a coluna com o que há dentro dela. */
const branch = (label, count, kids, cls = '') => {
  const b = h('button', { class: 'pr', type: 'button', onclick: () => { b.parentNode.querySelector('.on')?.classList.remove('on'); b.classList.add('on'); show([...pg.children].indexOf(b.parentNode) + 1, kids(), cls); } }, h('span', {}, label), h('small', {}, count), h('i', {}, '›'));
  return b;
};
const chRow = (c) => {
  const sub = h('small', {}), b = h('button', { class: 'grow' + (c === NOW ? ' cur' : ''), type: 'button', onclick: () => { shut(); open(c); } }, art(c), h('span', {}, h('b', {}, c.name), sub)), id = ST.api && streamId(c.url);
  if (id) { fills.set(b, () => guide(ST.api, id).then((l) => { sub.textContent = around(l).now?.t || ''; })); io.observe(b); }   // o programa só é pedido quando o canal aparece na tela
  return b;
};
const chRows = (list) => {   // 150 por vez: uma categoria pode ter milhares
  const out = list.slice(0, 150).map(chRow);
  if (list.length > 150) { const m = h('button', { class: 'btn ghost more', type: 'button', onclick: () => m.replaceWith(...chRows(list.slice(150))) }, `Mostrar mais (${fmt(list.length - 150)})`); out.push(m); }
  return out;
};
/* TV ao vivo: as categorias do servidor, na ordem dele, direto na 1ª coluna. */
const liveRows = (by) => [...by].map(([k, n]) => branch(k, fmt(n), () => chRows(peers({ kind: 'live', cat: k }))));
const seasonRows = () => [...seasons(SER.list)].map(([s, es]) => branch(`Temporada ${s}`, `${es.length} ep.`, () => es.map((e) => epBtn(SER.c, SER.list, e)), 'eps'));
function openDrawer() {
  io?.disconnect(); io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { io.unobserve(x.target); fills.get(x.target)?.(); } }));
  const by = new Map(); for (const c of ST.items.live) by.set(c.cat, (by.get(c.cat) || 0) + 1);
  show(0, SER ? seasonRows() : liveRows(by));
  pl.setAttribute('data-g', ''); pg.inert = false; edge.setAttribute('aria-expanded', 'true');
  /* já abre no que está tocando: clica sozinho na categoria (ou temporada) atual */
  pg.firstChild.children[SER ? [...seasons(SER.list).keys()].indexOf(SER.cur.s) : [...by.keys()].indexOf(NOW.cat)]?.click();
  const cu = pg.querySelector('.cur'); if (cu) cu.parentNode.scrollTop = cu.offsetTop - cu.parentNode.clientHeight / 2;
  pg.querySelectorAll('.on').forEach((r) => { r.parentNode.scrollTop = Math.max(0, r.offsetTop - 60); });
}
edge.onclick = () => { if (edge.hasAttribute('data-menu')) drawerOpen() ? shut() : openDrawer(); };
pl.addEventListener('cancel', (e) => { if (drawerOpen()) { e.preventDefault(); shut(); } });   // Esc fecha primeiro o menu, depois o player

/* Controles: botões embaixo, somem sozinhos com o vídeo rodando. */
const psk = $('#psk'), ptm = $('#ptm'), pvl = $('#pvl');
let pausedAt = 0, scrub = false, idleT = 0, wasIdle = false;
const clock = (n) => { n = Math.max(0, Math.floor(n)); const m = String(Math.floor(n / 60) % 60).padStart(2, '0'), s = String(n % 60).padStart(2, '0'); return n >= 3600 ? `${Math.floor(n / 3600)}:${m}:${s}` : `${+m}:${s}`; };
const stopped = () => video.paused && !player.info(video)?.hold;   // o player segura a imagem de propósito para juntar estoque: isso não é pausa
const toggle = () => {
  if (!stopped()) { pausedAt = Date.now(); return video.pause(); }
  if (NOW?.kind === 'live' && pausedAt && Date.now() - pausedAt > 3000) { pausedAt = 0; return open(NOW); }   // shortcut: ao vivo reabre o canal em vez de continuar de onde parou; para pausar com retomada exata seria preciso guardar o vídeo parado
  video.play().catch(() => {});
};
const wake = () => { pl.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (!video.paused && !drawerOpen()) pl.classList.add('idle'); }, 3500); };
for (const t of ['pointermove', 'pointerdown', 'keydown']) pl.addEventListener(t, wake);
$('#ppp').onclick = toggle;
['play', 'pause', 'playing', 'waiting', 'emptied'].forEach((t) => video.addEventListener(t, () => pl.toggleAttribute('data-p', stopped())));
video.addEventListener('pointerdown', () => { wasIdle = pl.classList.contains('idle'); });   // toque para acordar os botões não pausa
video.addEventListener('click', () => { if (!wasIdle) drawerOpen() ? shut() : toggle(); });
video.addEventListener('timeupdate', () => {
  const d = video.duration; if (pl.dataset.k === 'live') return;
  if (!(d > 0) || !isFinite(d)) { ptm.textContent = ''; return; }
  if (!scrub) psk.value = (video.currentTime / d) * 1000;
  ptm.textContent = `${clock(video.currentTime)} / ${clock(d)}`;
  if (SER && video.currentTime > d * 0.9) markSeen();   // viu quase tudo: conta como assistido
  saveProg();
});
video.addEventListener('ended', markSeen);
psk.addEventListener('input', () => { scrub = true; if (isFinite(video.duration)) video.currentTime = (psk.value / 1000) * video.duration; });
psk.addEventListener('change', () => { scrub = false; });
$('#pmu').onclick = () => { const mute = !(video.muted || video.volume === 0); video.muted = mute; if (!mute && video.volume === 0) video.volume = 0.5; };
pvl.addEventListener('input', () => { video.volume = +pvl.value; video.muted = video.volume === 0; });
video.addEventListener('volumechange', () => { pl.toggleAttribute('data-m', video.muted || video.volume === 0); pvl.value = video.muted ? 0 : video.volume; });

async function open(c, t = 0) {
  RESUME = t; armed = false;
  curCat = c.cat || ''; NOW = c; SER = null; showGuide(c); navBtns();
  if (!c.sid && !c.eps) return play(c.name, c.url, c.kind);
  const d = $('#ep'), box = $('#epl'); $('#ept').textContent = c.name; d.showModal();
  if (c.eps) return showEps(c, c.eps);
  box.replaceChildren(h('p', { role: 'status' }, 'Carregando episódios…'));
  try { showEps(c, await epList(c)); } catch { box.replaceChildren(h('p', { class: 'err' }, 'Não foi possível carregar os episódios. Tente de novo.')); }
}
async function epList(c) {
  if (c.eps) return c.eps;
  const { base, u, p, q } = ST.api, info = await q(`get_series_info&series_id=${c.sid}`), list = [];
  for (const [s, eps] of Object.entries(info.episodes || {})) for (const e of eps)
    list.push({ s: +(e.season || s), e: +e.episode_num, title: e.title, url: `${base}/series/${encodeURIComponent(u)}/${encodeURIComponent(p)}/${e.id}.${e.container_extension || 'mp4'}` });
  return list;
}
$('#epx').onclick = () => $('#ep').close();

/* ---------- login ---------- */
let mode = 'x';
const setMode = (m) => { mode = m; $('#t-x').setAttribute('aria-selected', m === 'x'); $('#t-m').setAttribute('aria-selected', m === 'm'); $('#p-x').hidden = m !== 'x'; $('#p-m').hidden = m !== 'm'; $('#err').textContent = ''; };
$('#t-x').onclick = () => setMode('x'); $('#t-m').onclick = () => setMode('m');
document.querySelectorAll('#nav [data-tab]').forEach((b) => b.addEventListener('click', () => { go(b.dataset.tab); $('#main').focus({ preventScroll: true }); }));
addEventListener('scroll', () => $('#nav').classList.toggle('solid', scrollY > 30), { passive: true });
$('#out').onclick = async () => { if (ST.sess?.id) return ACT.del(ST.sess.id); await idbSet('session', null); if (ST.sess?.mode === 'x') await idbSet(ckey(ST.sess), null); location.reload(); };   // Sair remove a lista em uso; se sobrar outra salva, abre ela
$('#cx').onclick = () => { if (adding) { ST.sess = adding.s; ST.api = adding.a; } adding = null; $('#cx').hidden = true; $('#err').textContent = ''; $('#auth').hidden = true; $('#app').hidden = false; go('config'); };

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#err'), btn = $('#go');
  if (Date.now() < lockUntil) { err.textContent = 'Muitas tentativas. Aguarde alguns segundos e tente de novo.'; return; }
  err.textContent = ''; btn.disabled = true; btn.textContent = 'Entrando…';
  try {
    let sess, notice = '', noScheme = false;
    const keep = $('#keep').checked;
    if (mode === 'x') {
      let base = $('#srv').value.trim(); const u = $('#usr').value.trim(), p = $('#pwd').value;
      if (!base || !u || !p) throw new Error('Preencha servidor, usuário e senha.');
      noScheme = !/^https?:\/\//i.test(base);
      if (noScheme) base = 'http://' + base;   // sem protocolo digitado: tenta http (o normal em painel IPTV, vai pelo proxy) e, se não conectar, https (abaixo)
      base = safe(base, ['https:', 'http:']); if (!base) throw new Error('Endereço do servidor inválido.');
      sess = { mode: 'x', base: base.replace(/\/+$/, ''), u, p };
    } else {
      const f = $('#mf').files[0], u = $('#mu').value.trim();
      let stream;
      if (f) stream = f.stream();
      else if (u) {
        if (!safe(u, ['https:', 'http:'])) throw new Error('Informe um endereço http(s) válido.');
        const r = await fetch(viaProxy(u), FO(LIST_TIMEOUT)).catch(() => { throw netErr(); });
        if (!r.ok || !r.body) throw netErr();
        stream = r.body;
      } else throw new Error('Informe o endereço da lista ou escolha um arquivo.');
      const mb = (n) => (n / 1048576).toFixed(0);
      const { items, truncated } = await parseM3UStream(stream, {
        maxBytes: 1.5e9,
        onProgress: (n, b) => { btn.textContent = `Lendo lista… ${n.toLocaleString('pt-BR')} itens (${mb(b)} MB)`; },
      }).catch((e) => { if (e?.name === 'AbortError' || e?.name === 'TimeoutError') throw new Error('A lista demorou demais para baixar. Tente de novo ou baixe o arquivo e use "arquivo .m3u".'); throw netErr(); });
      if (truncated) notice = `Lista muito grande: carreguei os primeiros ${MAX_ITEMS.toLocaleString('pt-BR')} itens.`;
      sess = { mode: 'm', items };
    }
    btn.textContent = 'Montando catálogo…';
    try { await start(sess, keep); } catch (e) {
      if (!(noScheme && sess.mode === 'x' && /^Não foi possível conectar/.test(e?.message || ''))) throw e;
      sess = { ...sess, base: sess.base.replace(/^http:/i, 'https:') }; await start(sess, keep);   // painel que só atende em https
    }
    fails = 0; $('#pwd').value = ''; $('#mf').value = ''; $('#nm').value = '';
    if (keep) { try { await remember(sess, $('#nm').value); } catch { notice ||= 'Não consegui salvar a lista neste aparelho.'; } }
    adding = null; $('#cx').hidden = true;
    if (notice) $('#main').prepend(h('p', { class: 'empty', role: 'status' }, notice));
  } catch (x) {
    if (fails++ >= 4) { lockUntil = Date.now() + 30000; fails = 0; }
    if (adding) { ST.sess = adding.s; ST.api = adding.a; }   // adicionar lista que falhou: a lista em uso continua valendo
    $('#app').hidden = true; $('#auth').hidden = false; err.textContent = x.message || 'Algo deu errado. Tente de novo.';
  } finally { btn.disabled = false; btn.textContent = 'Entrar'; }
});

/* ---------- abertura ---------- */
// O splash toca toda vez que a página abre e roda em paralelo ao carregamento dos dados.
(async () => {
  const sp = $('#splash'), reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const seen = false;
  let exited = false; const afterExit = [];
  runSplash(sp, { reduced: false, onExit: () => { exited = true; afterExit.splice(0).forEach((f) => f()); } }).catch(() => { sp.remove(); exited = true; afterExit.splice(0).forEach((f) => f()); });
  const later = (f) => (exited ? f() : afterExit.push(f));
  let sess = await idbGet('session');
  try {
    if (sess && !sess.id) sess = await remember(sess);                                  // lista de antes das Configurações: entra na biblioteca
    else if (sess?.mode === 'm' && !sess.items) sess = await loadList(sess.id);
    else if (!sess) { const f = (await getLists())[0]; sess = f ? await loadList(f.id) : null; if (sess) await idbSet('session', activeRef(sess)); }
  } catch { sess = null; }
  const showLogin = (msg) => {
    if (msg) $('#err').textContent = msg;
    const a = $('#auth'); a.hidden = false;
    later(() => {
      if (!seen) a.classList.add('in');
      if (!matchMedia('(pointer:coarse)').matches) setTimeout(() => $('#srv').focus({ preventScroll: true }), seen ? 0 : 300);
    });
  };
  if (sess) {
    try { await start(sess, true); return; } catch (x) { $('#app').hidden = true; return showLogin(x.message); }
  }
  showLogin();
})();

/* ---------- pesquisa da barra do topo ---------- */
// Sugestões enquanto digita (até 5 por grupo: Canais, Séries, Filmes). Quem começa com o texto vem primeiro. Sem adultos. Escolher abre o item.
(() => {
  const input = $('#gq'), drop = $('#gdrop'); let t, opts = [], sel = -1;
  const fold = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const score = (c, q) => { const n = (c._g ??= fold(c.name)), i = n.indexOf(q); return i < 0 ? -1 : i === 0 ? 0 : n[i - 1] === ' ' ? 1 : 2; };
  const close = () => { drop.hidden = true; input.setAttribute('aria-expanded', 'false'); sel = -1; };
  const mark = (i) => { sel = i; opts.forEach((o, j) => o.el.setAttribute('aria-selected', String(j === i))); opts[i]?.el.scrollIntoView({ block: 'nearest' }); };
  const choose = (c) => { close(); input.value = ''; input.blur(); openAny(c); };
  const run = () => {
    const q = fold(input.value.trim()); if (!q) return close();
    opts = []; const kids = [];
    for (const [k, title] of [['live', 'Canais'], ['series', 'Séries'], ['movie', 'Filmes']]) {
      const r = []; for (const c of ST.items?.[k] || []) { const sc = score(c, q); if (sc >= 0 && !isAdult(c.cat, c.name)) r.push([sc, c]); }
      if (!r.length) continue;
      r.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length);
      kids.push(h('div', { class: 'gh' }, title));
      for (const [, c] of r.slice(0, 5)) { const el = h('div', { class: 'go', role: 'option', 'aria-selected': 'false', onpointerdown: (e) => e.preventDefault(), onclick: () => choose(c) }, h('b', {}, c.name), c.cat && k !== 'live' ? h('small', {}, catParts(c.cat).label) : ''); opts.push({ el, c }); kids.push(el); }
    }
    drop.replaceChildren(...(kids.length ? kids : [h('p', { class: 'gn', role: 'status' }, 'Nada encontrado.')]));
    drop.hidden = false; input.setAttribute('aria-expanded', 'true'); sel = -1;
  };
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 120); });
  input.addEventListener('focus', () => { if (input.value.trim()) run(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { close(); input.blur(); }
    else if (e.key === 'ArrowDown' && opts.length) { e.preventDefault(); mark((sel + 1) % opts.length); }
    else if (e.key === 'ArrowUp' && opts.length) { e.preventDefault(); mark((sel - 1 + opts.length) % opts.length); }
    else if (e.key === 'Enter' && opts.length && !drop.hidden) { e.preventDefault(); choose(opts[Math.max(sel, 0)].c); }
  });
})();
