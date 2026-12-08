import { parseM3U, parseM3UStream, MAX_ITEMS } from './m3u.js';
import { idbGet, idbSet } from './storage.js';
import * as player from './player.js';
import { runSplash } from './splash.js';
import { viaProxy } from './proxy.js';
import { liveExt, accountProblem } from './account.js';
import { catParts, buildCats, isLoop } from './cats.js';
import { findInList, m3uText, m3uName, openable } from './vodfix.js';

const $ = (s) => document.querySelector(s);
const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) n === 'class' ? (e.className = v) : n.startsWith('on') ? e.addEventListener(n.slice(2), v) : e.setAttribute(n, v);
  e.append(...k); return e;
};
const KIND = { live: 'TV ao vivo', movie: 'Filmes', series: 'Séries' };
const ST = { items: { live: [], movie: [], series: [] }, tab: 'home', sess: null, api: null, fav: new Set(), cats: {} };
const safe = (u, p = ['https:']) => { try { const x = new URL(u); return p.includes(x.protocol) && !x.username && !x.password ? x.href : ''; } catch { return ''; } };
const HTTP = ['https:', 'http:'];
const isImg = (u) => !!safe(u, HTTP);
const imgSrc = (u) => viaProxy(safe(u, HTTP));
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
  if (/24h|canais|ao vivo/.test(g)) return 'live';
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
  const q = (a) => fetch(viaProxy(`${base}/player_api.php?username=${encodeURIComponent(u)}&password=${encodeURIComponent(p)}${a ? '&action=' + a : ''}`), FO())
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
    movie: arr(M).map((x) => ({ kind: 'movie', name: nm(x.name), logo: x.stream_icon, cat: catOf(cm.get(String(x.category_id))), url: `${base}/movie/${eu}/${ep}/${x.stream_id}.${x.container_extension || 'mp4'}` })),
    series: arr(S).map((x) => ({ kind: 'series', name: nm(x.name), logo: x.cover, cat: catOf(cs.get(String(x.category_id))), sid: x.series_id })),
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
  ST.items = items;
  ST.cats = { live: buildCats(items.live, 'live'), movie: buildCats(items.movie, 'movie'), series: buildCats(items.series, 'series') };
}
/* cache=true (só com "Manter conectado"): o catálogo da última vez aparece na hora e é trocado pelo do servidor quando ele responder. */
async function start(sess, cache = false) {
  ST.sess = sess;
  $('#auth').hidden = true; $('#app').hidden = false; skeleton();
  const f = await idbGet('fav'); ST.fav = new Set(Array.isArray(f) ? f : []);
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
}

/* ---------- interface ---------- */
const art = (c) => {
  const d = h('div', { class: 'art' }, h('span', {}, c.name.slice(0, 2).toUpperCase()));
  if (isImg(c.logo)) { const i = new Image(); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; i.onerror = () => i.remove(); i.src = imgSrc(c.logo); d.append(i); }
  return d;
};
/* Favoritos: guardados só neste navegador, por tipo + nome + categoria (nunca a URL, que leva usuário e senha). */
const fk = (c) => `${c.kind}|${c.name}|${c.cat}`;
const isFav = (c) => ST.fav.has(fk(c));
let onFav = null;
const card = (c) => {
  const star = h('button', { class: 'fav', type: 'button', 'aria-label': 'Favorito: ' + c.name, 'aria-pressed': String(isFav(c)), onclick: () => {
    const k = fk(c); ST.fav.has(k) ? ST.fav.delete(k) : ST.fav.add(k); idbSet('fav', [...ST.fav]);
    star.setAttribute('aria-pressed', String(isFav(c))); star.textContent = isFav(c) ? '★' : '☆'; if (onFav) onFav();
  } }, isFav(c) ? '★' : '☆');
  return h('div', { class: 'cw ' + c.kind }, h('button', { class: 'cardb ' + c.kind, type: 'button', onclick: () => open(c) }, art(c), h('b', {}, c.name), c.cat && c.kind !== 'live' ? h('small', {}, catParts(c.cat).label) : ''), star);
};
const withImg = (a) => a.filter((c) => isImg(c.logo));
const spread = (a, n) => (a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.floor((i * a.length) / n)]));
const row = (k) => {
  const a = ST.items[k]; if (!a.length) return '';
  const shown = [...withImg(a).slice(0, 24), ...a.filter((c) => !isImg(c.logo))].slice(0, 24);
  return h('section', {}, h('div', { class: 'rowh' }, h('h2', {}, KIND[k]), h('button', { class: 'link', type: 'button', onclick: () => go(k) }, 'Ver tudo')), h('div', { class: 'rail' }, ...shown.map(card)));
};
let heroTimer = 0;
function hero() {
  clearInterval(heroTimer);
  const m = spread(withImg(ST.items.movie), 4), s = spread(withImg(ST.items.series), 4), f = [];
  for (let i = 0; i < 4; i++) { if (m[i]) f.push(m[i]); if (s[i]) f.push(s[i]); }   // só filmes e séries
  if (!f.length) return '';
  const rail = h('div', { class: 'slides', tabindex: '0', 'aria-label': 'Filmes e séries em destaque' }, ...f.map((c) => {
    const bg = h('div', { class: 'bg' }); bg.style.backgroundImage = `url(${JSON.stringify(imgSrc(c.logo))})`;
    const p = new Image(); p.className = 'pst'; p.alt = ''; p.referrerPolicy = 'no-referrer'; p.src = imgSrc(c.logo);
    return h('article', { class: 'slide' }, bg, h('div', { class: 'sc' }, h('span', { class: 'kind' }, KIND[c.kind]), h('h2', {}, c.name), c.cat ? h('p', { class: 'cat' }, catParts(c.cat).label) : '',
      h('button', { class: 'btn', type: 'button', onclick: () => open(c) }, c.kind === 'series' ? 'Ver episódios' : 'Assistir')), p);
  }));
  const n = h('span', {}, `1 de ${f.length}`), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const at = () => Math.round(rail.scrollLeft / rail.clientWidth);
  const to = (i) => rail.scrollTo({ left: ((i + f.length) % f.length) * rail.clientWidth, behavior: calm ? 'auto' : 'smooth' });
  rail.addEventListener('scroll', () => { n.textContent = `${at() + 1} de ${f.length}`; });
  let hold = false; for (const ev of ['pointerenter', 'focusin']) rail.addEventListener(ev, () => { hold = true; }); for (const ev of ['pointerleave', 'focusout']) rail.addEventListener(ev, () => { hold = false; });
  if (!calm) heroTimer = setInterval(() => { if (!rail.isConnected) clearInterval(heroTimer); else if (!hold && !pl.open) to(at() + 1); }, 6500);
  return h('section', { class: 'hero' }, rail, h('div', { class: 'hc glass' }, n, h('button', { type: 'button', 'aria-label': 'Anterior', onclick: () => to(at() - 1) }, '‹'), h('button', { type: 'button', 'aria-label': 'Próximo', onclick: () => to(at() + 1) }, '›')));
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
const dlg = $('#cs');
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
$('#csx').onclick = () => dlg.close();

function go(tab, start = '') {
  ST.tab = tab; clearInterval(heroTimer); onFav = null;
  document.querySelectorAll('#nav [data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab));
  const m = $('#main');
  if (tab === 'home') {
    const rows = [secRow('Jogos do dia'), hero(), favRow(), secRow('Canais abertos'), row('movie'), row('series'), secRow('Esportes')];
    if (ST.items.live.length && !rows[0] && !rows[3] && !rows[6]) rows.push(row('live'));   // lista sem essas seções: mostra a TV ao vivo inteira
    return m.replaceChildren(...rows);
  }
  const all = ST.items[tab], groups = ST.cats[tab] || []; let q = '', cat = start, n = 60;
  const sets = new Map(), setOf = (name) => sets.get(name) || sets.set(name, new Set((groups.find((x) => x.name === name)?.cats || []).map((x) => x.cat))).get(name);
  const nameOf = () => (cat === '' ? 'Todos' : cat === '__fav' ? 'Favoritos' : cat.startsWith('sec:') ? cat.slice(4) : catParts(cat).label);
  const grid = h('div', { class: 'grid ' + tab }), more = h('button', { class: 'btn ghost', type: 'button', hidden: '', onclick: () => { n += 60; fill(); } }, 'Mostrar mais');
  const info = h('p', { class: 'muted', role: 'status' }), cur = h('b', {}, 'Todos'), quick = h('div', { class: 'quick', role: 'group', 'aria-label': 'Atalhos de categoria' });
  const pick = (val) => { cat = val; n = 60; q = ''; s.value = ''; chips(); fill(); if (dlg.open) dlg.close(); };
  const chip = (label, val, count) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(val === cat), onclick: () => pick(val) }, label, h('i', {}, count.toLocaleString('pt-BR')));
  function chips() {
    quick.replaceChildren(chip('Todos', '', all.length), chip('★ Favoritos', '__fav', all.filter(isFav).length), ...groups.map((g) => chip(g.name, 'sec:' + g.name, g.count)));
    cur.textContent = nameOf();
  }
  function sheet() {
    const term = $('#csq').value.trim().toLowerCase();
    const tile = (label, val, count, tag) => h('button', { class: 'tile', type: 'button', 'aria-pressed': String(val === cat), onclick: () => pick(val) }, h('span', {}, label), tag ? h('small', {}, tag) : '', h('i', {}, count.toLocaleString('pt-BR')));
    const parts = [h('div', { class: 'tiles' }, tile('Todos', '', all.length), tile('★ Favoritos', '__fav', all.filter(isFav).length))];
    for (const g of groups) {
      const list = g.cats.filter((x) => !term || x.cat.toLowerCase().includes(term) || g.name.toLowerCase().includes(term));
      if (!list.length) continue;
      parts.push(h('section', { class: 'sec' }, h('button', { class: 'sech', type: 'button', onclick: () => pick('sec:' + g.name) }, h('h3', {}, g.name), h('span', {}, `Ver tudo · ${g.count.toLocaleString('pt-BR')}`)),
        h('div', { class: 'tiles' }, ...list.map((x) => tile(x.label, x.cat, x.count, x.prefix)))));
    }
    if (parts.length === 1 && term) parts.push(h('p', { class: 'empty' }, 'Nenhuma categoria com esse nome.'));
    $('#csb').replaceChildren(...parts);
  }
  const fill = () => {
    const v = q ? all.filter((c) => (c._n ??= c.name.toLowerCase()).includes(q)) : cat === '__fav' ? all.filter(isFav) : cat.startsWith('sec:') ? all.filter((c) => setOf(cat.slice(4)).has(c.cat)) : cat ? all.filter((c) => c.cat === cat) : all;
    grid.replaceChildren(...(v.length ? v.slice(0, n).map(card) : [h('p', { class: 'empty' }, cat === '__fav' && !q ? 'Você ainda não marcou favoritos. Toque na estrela de um item.' : all.length ? 'Nada encontrado. Troque a categoria ou a busca.' : `Sua lista não tem itens em ${KIND[tab]}.`)]));
    more.hidden = v.length <= n;
    info.textContent = v.length ? `${Math.min(n, v.length).toLocaleString('pt-BR')} de ${v.length.toLocaleString('pt-BR')}${q ? ` para “${q}” (em todas as categorias)` : ` em ${nameOf()}`}` : '';
  };
  onFav = () => { chips(); if (cat === '__fav') fill(); };
  let t; const s = h('input', { type: 'search', placeholder: `Buscar em ${KIND[tab]}`, 'aria-label': `Buscar em ${KIND[tab]}`, oninput: (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim().toLowerCase(); n = 60; fill(); }, 150); } });
  const open = h('button', { class: 'catbtn', type: 'button', onclick: () => { $('#csq').value = ''; sheet(); dlg.showModal(); } }, h('span', { 'aria-hidden': 'true' }, '☰'), 'Categorias', cur);
  $('#csq').oninput = sheet;
  m.replaceChildren(h('h1', {}, KIND[tab]), h('div', { class: 'results' }, h('div', { class: 'toolbar' }, s, open), quick, info, grid, more));
  chips(); fill();
}

/* ---------- reprodução ---------- */
const pl = $('#pl'), ov = $('#ov'), ovt = $('#ovt'), ova = $('#ova'), video = $('#video');
/* say(texto, erro?, botões?): o aviso sobre o vídeo; os botões (opcionais) aparecem embaixo do texto. */
const say = (t, e = false, acts = null) => { ovt.textContent = t; ov.classList.toggle('e', e); ova.replaceChildren(...(acts || [])); ova.hidden = !acts; ov.hidden = !t; };
/* Plano B de filme/série: quando o servidor recusa o proxy (ou o navegador não decodifica), o próprio aparelho abre o endereço, sem Cloudflare no meio. */
function extActions(title, url) {
  if (!openable(url)) return null;
  const copy = h('button', { class: 'btn ghost', type: 'button' }, 'Copiar endereço');
  copy.onclick = async () => { try { await navigator.clipboard.writeText(url); copy.textContent = 'Endereço copiado'; } catch { copy.textContent = 'Não foi possível copiar'; } };
  const vlc = h('button', { class: 'btn ghost', type: 'button' }, 'Baixar para o VLC (.m3u)');
  vlc.onclick = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([m3uText(title, url)], { type: 'audio/x-mpegurl' })), download: m3uName(title) });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  return [h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir direto no navegador'), vlc, copy];
}
const CODEC = 'O navegador não consegue tocar este formato ou codec (comum em .mkv/.avi com áudio AC3/DTS ou vídeo HEVC/H.265, que é o caso de muitos canais 4K). Tente outro item ou outro navegador.';
/* Quando nada toca, pergunta ao servidor (pelo proxy) o que acontece e explica o motivo real. */
async function probe(url) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 12000);
  try {
    const r = await fetch(viaProxy(url, { v: /\/(movie|series)\//i.test(url) }), { headers: { Range: 'bytes=0-1' }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ac.signal });
    const st = r.status, out = {
      st, host: r.headers.get('x-asc-final') || '', hops: r.headers.get('x-asc-hops') || '', ours: r.headers.get('x-asc-error') === '1', ct: (r.headers.get('content-type') || '').split(';')[0],
      sandbox: (r.headers.get('content-security-policy') || '').includes('sandbox'), txt: st >= 400 ? (await r.text()).slice(0, 80) : '',
    };
    try { await r.body?.cancel(); } catch { /* ok */ }
    return out;
  } finally { clearTimeout(timer); }
}
/* Em recusa 401/403, consulta a conta (Xtream) para saber se venceu, se foi desativada ou se estourou o limite de telas. */
async function accountWhy() {
  if (!ST.api) return '';
  try { return accountProblem(await ST.api.q('')); } catch { return ''; }
}
/* Devolve { m: mensagem, retry: vale tentar de novo sozinho? } */
async function diagnose(url, title, err) {
  const d = await diagnose0(url, title, err);
  const denied = /HTTP (401|403|461)\b/.test(d), slot = d.startsWith('Limite de telas');
  /* recusa (403) com a conta em dia costuma ser o provedor ainda segurando a tela do canal anterior: vale uma nova tentativa */
  return { m: d, denied: denied && !/venceu|desativada|bloqueada|vencida/.test(d), retry: slot ? 2 : denied && !/venceu|desativada|bloqueada|vencida/.test(d) ? 1 : 0 };
}
async function diagnose0(url, title, err) {
  const codec = err?.code === 4 || err?.name === 'NotSupportedError';   // atenção: o navegador também usa o código 4 quando o servidor responde erro HTTP
  const viaP = /^http:\/\//i.test(url), alt = url.replace(/\.m3u8?(\?.*)?$/i, '.ts$1');
  try {
    let r = await probe(url);
    if (r.st >= 400 && alt !== url) { const r2 = await probe(alt).catch(() => null); if (r2 && r2.st < 400) r = r2; }   // canal ao vivo: o .ts pode estar liberado quando o .m3u8 não
    const { st, ours, ct, sandbox, txt, host, hops } = r;
    const vod = /\/(movie|series)\//i.test(url);
    if (viaP && !ours && !sandbox) return 'Este endereço é http:// e o site não tem o proxy (Cloudflare Worker). Sem ele o navegador bloqueia o canal. Hospedagens como o GitHub Pages não têm proxy.';
    if (ours && st === 403) return `O proxy recusou a chamada (${txt}). Atualize a página (Ctrl+F5) ou tente outro navegador.`;
    if (ours && st === 502) return 'O proxy do site não conseguiu falar com o servidor do canal. Ele pode estar offline ou bloquear os servidores do Cloudflare (comum em provedores IPTV).';
    if (st === 401 || st === 403) {
      return (await accountWhy())
        || (vod ? `O servidor de filmes e séries${host ? ' (' + host + ')' : ''} recusou o acesso (HTTP ${st}) quando o site pediu pelo proxy do Cloudflare${+hops ? `, depois de ${hops} redirecionamento(s)` : ''}. A conta está em dia e os canais abrem, então o bloqueio é só neste servidor, que não aceita o proxy. Use uma das opções abaixo: o seu aparelho acessa o filme direto, sem o proxy.`
          : viaP ? `O provedor recusou o acesso (HTTP ${st}) quando o site pediu pelo proxy${host ? ' (servidor ' + host + ')' : ''}. A conta parece em dia e sem excesso de telas, então o provedor deve bloquear os servidores do Cloudflare. Se ele tiver endereço https://, entre com esse endereço. Ou use o app ASC no TX9 ou no celular.`
          : `O provedor recusou o acesso (HTTP ${st}). A conta parece em dia. Pergunte ao provedor se este canal e este formato estão liberados.`);
    }
    if (st === 404) return 'O provedor não encontrou este canal (HTTP 404). A lista pode estar desatualizada.';
    if (st >= 400) return `O provedor respondeu HTTP ${st}${txt ? ' — ' + txt : ''}.`;
    if (codec) return CODEC;
    return `O servidor respondeu (HTTP ${st}, ${ct || 'sem tipo'}), mas o navegador não conseguiu tocar. ${/4k|hevc|h\.?265/i.test(title) ? 'Canais 4K costumam usar HEVC/H.265, que muitos navegadores não decodificam.' : 'O formato ou codec pode não ser suportado.'}`;
  } catch (e) {
    return e?.name === 'AbortError' ? 'O servidor do canal demorou demais para responder (mais de 12 s). Provavelmente está fora do ar.'
      : viaP ? 'Não foi possível falar com o proxy do site. Confira a conexão e se o site está publicado no Cloudflare Workers.'
      : 'O servidor do canal bloqueia acesso de sites (CORS) ou está offline.';
  }
}
let playId = 0, curCat = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* Antes de tocar, confere no provedor se há tela livre. Se a tela anterior (ou a conexão extra que o navegador abre num filme)
   ainda não foi liberada, espera até ~20 s em vez de falhar. */
async function waitSlot(id) {
  if (!ST.api) return true;
  for (let k = 0; k < 7; k++) {
    let u; try { u = (await ST.api.q('')).user_info || {}; } catch { return true; }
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
  const id = ++playId, slow = kind === 'live' && isLoop(title, curCat);   // canal 24 h / adulto: abre pelo .ts, espera mais, reconecta sozinho
  $('#plt').textContent = title; say('Carregando…'); if (!pl.open) pl.showModal();
  if (!(await waitSlot(id)) || id !== playId || !pl.open) return;
  say(slow ? 'Carregando… canais 24 horas e adultos podem demorar alguns segundos para abrir.' : 'Carregando…');
  const fail = (e) => diagnose(url, title, e).then(async ({ m, retry, denied }) => {
    if (id !== playId || !pl.open) return;
    const ext = kind !== 'live' ? extActions(title, url) : null;   // filme/série: sempre oferece o plano B (abrir direto / VLC)
    if (denied && kind !== 'live' && !fromList && ST.api) {   // como o DESK: o endereço certo do filme/episódio é o que o servidor lista no get.php
      say('O servidor recusou o endereço montado pela API. Procurando o endereço na lista dele (até 25 s)… Se preferir não esperar, use uma opção abaixo.', false, ext);
      const u2 = await findInList(ST.api, url);
      if (id !== playId || !pl.open) return;
      if (u2 && u2 !== url) return play(title, u2, kind, 0, true);
    }
    if (tries < retry) {
      const sec = retry === 2 ? 8 : 4;
      say(`${m} Tentando de novo em ${sec} segundos…`, true, ext);
      setTimeout(() => { if (id === playId && pl.open) play(title, url, kind, tries + 1, true); }, sec * 1000);   // true: a lista do servidor já foi procurada, não repete (era a maior espera)
    } else say(m, true, ext);
  });
  player.play(video, url, fail, kind, { slow, onStatus: (t) => { if (id === playId && pl.open) say(t); } }).catch(fail);
}
video.addEventListener('playing', () => say(''));
video.addEventListener('waiting', () => say('Carregando…'));
pl.addEventListener('close', () => { playId++; player.stop(video); player.release(); });   // release: o proxy cancela o que sobrou e o provedor libera a tela
$('#plx').onclick = () => pl.close();
function showEps(c, list) {
  const box = $('#epl'), seasons = new Map();
  for (const e of list) (seasons.get(e.s) || seasons.set(e.s, []).get(e.s)).push(e);
  box.replaceChildren(...(list.length ? [...seasons].flatMap(([s, eps]) => [h('h3', {}, `Temporada ${s}`), h('div', { class: 'eps' }, ...eps.map((e) =>
    h('button', { type: 'button', onclick: () => { $('#ep').close(); play(`${c.name} · T${s} E${e.e}`, e.url, 'series'); } }, `E${e.e} — ${e.title || 'Episódio'}`)))]) : [h('p', {}, 'Nenhum episódio disponível.')]));
}
async function open(c) {
  curCat = c.cat || '';
  if (!c.sid && !c.eps) return play(c.name, c.url, c.kind);
  const d = $('#ep'), box = $('#epl'); $('#ept').textContent = c.name; d.showModal();
  if (c.eps) return showEps(c, c.eps);
  box.replaceChildren(h('p', { role: 'status' }, 'Carregando episódios…'));
  try {
    const { base, u, p, q } = ST.api, info = await q(`get_series_info&series_id=${c.sid}`), list = [];
    for (const [s, eps] of Object.entries(info.episodes || {})) for (const e of eps)
      list.push({ s: +(e.season || s), e: +e.episode_num, title: e.title, url: `${base}/series/${encodeURIComponent(u)}/${encodeURIComponent(p)}/${e.id}.${e.container_extension || 'mp4'}` });
    showEps(c, list);
  } catch { box.replaceChildren(h('p', { class: 'err' }, 'Não foi possível carregar os episódios. Tente de novo.')); }
}
$('#epx').onclick = () => $('#ep').close();

/* ---------- login ---------- */
let mode = 'x';
const setMode = (m) => { mode = m; $('#t-x').setAttribute('aria-selected', m === 'x'); $('#t-m').setAttribute('aria-selected', m === 'm'); $('#p-x').hidden = m !== 'x'; $('#p-m').hidden = m !== 'm'; $('#err').textContent = ''; };
$('#t-x').onclick = () => setMode('x'); $('#t-m').onclick = () => setMode('m');
document.querySelectorAll('#nav [data-tab]').forEach((b) => b.addEventListener('click', () => { go(b.dataset.tab); $('#main').focus({ preventScroll: true }); }));
$('#out').onclick = async () => { await idbSet('session', null); if (ST.sess?.mode === 'x') await idbSet(ckey(ST.sess), null); location.reload(); };

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#err'), btn = $('#go');
  if (Date.now() < lockUntil) { err.textContent = 'Muitas tentativas. Aguarde alguns segundos e tente de novo.'; return; }
  err.textContent = ''; btn.disabled = true; btn.textContent = 'Entrando…';
  try {
    let sess, notice = '';
    if (mode === 'x') {
      let base = $('#srv').value.trim(); const u = $('#usr').value.trim(), p = $('#pwd').value;
      if (!base || !u || !p) throw new Error('Preencha servidor, usuário e senha.');
      if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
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
    await start(sess, $('#keep').checked); fails = 0; $('#pwd').value = ''; $('#mf').value = '';
    if (notice) $('#main').prepend(h('p', { class: 'empty', role: 'status' }, notice));
    if ($('#keep').checked) await idbSet('session', sess);
  } catch (x) {
    if (fails++ >= 4) { lockUntil = Date.now() + 30000; fails = 0; }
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
  const sess = await idbGet('session');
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
