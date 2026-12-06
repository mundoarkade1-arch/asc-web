import { parseM3U, parseM3UStream, MAX_ITEMS } from './m3u.js';
import { idbGet, idbSet } from './storage.js';
import * as player from './player.js';
import { runSplash } from './splash.js';
import { viaProxy } from './proxy.js';

const $ = (s) => document.querySelector(s);
const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) n === 'class' ? (e.className = v) : n.startsWith('on') ? e.addEventListener(n.slice(2), v) : e.setAttribute(n, v);
  e.append(...k); return e;
};
const KIND = { live: 'TV ao vivo', movie: 'Filmes', series: 'Séries' };
const ST = { items: { live: [], movie: [], series: [] }, tab: 'home', sess: null, api: null };
const safe = (u, p = ['https:']) => { try { const x = new URL(u); return p.includes(x.protocol) && !x.username && !x.password ? x.href : ''; } catch { return ''; } };
const HTTP = ['https:', 'http:'];
const isImg = (u) => !!safe(u, HTTP);
const imgSrc = (u) => viaProxy(safe(u, HTTP));
const nm = (s) => String(s ?? '').slice(0, 200);
const sig = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);   // aparelhos antigos não têm
const FO = (ms = 120000) => ({ referrerPolicy: 'no-referrer', credentials: 'omit', signal: sig(ms) });   // Xtream com lista grande demora
const LIST_TIMEOUT = 15 * 60 * 1000;   // baixar lista M3U grande (dezenas/centenas de MB)
let fails = 0, lockUntil = 0;
const kindOf = (c) => /\/movie\/|\.(mp4|mkv|avi)(\?|$)/i.test(c.url) || /filme|movie|vod|cinema/i.test(c.group) ? 'movie'
  : /\/series\/|s[eé]rie|novela/i.test(c.group + c.url) ? 'series' : 'live';

/* ---------- acesso à lista ---------- */
const netErr = () => new Error('Não foi possível conectar. Confira o endereço. O servidor pode estar offline ou recusar conexões do site. Se a lista for um arquivo, tente carregá-lo como arquivo M3U.');

async function loadXtream({ base, u, p }) {
  const q = (a) => fetch(viaProxy(`${base}/player_api.php?username=${encodeURIComponent(u)}&password=${encodeURIComponent(p)}${a ? '&action=' + a : ''}`), FO())
    .then((r) => { if (!r.ok) throw 0; return r.json(); }).catch(() => { throw netErr(); });
  const info = await q('');
  if (info?.user_info?.auth != 1) throw new Error('Usuário ou senha incorretos, ou conta inativa.');
  const [L, M, S] = await Promise.all([q('get_live_streams'), q('get_vod_streams'), q('get_series')]);
  const eu = encodeURIComponent(u), ep = encodeURIComponent(p), arr = (x) => (Array.isArray(x) ? x : []);
  ST.api = { base, u, p, q };
  return {
    live: arr(L).map((x) => ({ kind: 'live', name: nm(x.name), logo: x.stream_icon, url: `${base}/live/${eu}/${ep}/${x.stream_id}.m3u8` })),
    movie: arr(M).map((x) => ({ kind: 'movie', name: nm(x.name), logo: x.stream_icon, url: `${base}/movie/${eu}/${ep}/${x.stream_id}.${x.container_extension || 'mp4'}` })),
    series: arr(S).map((x) => ({ kind: 'series', name: nm(x.name), logo: x.cover, sid: x.series_id })),
  };
}
function sortKinds(list) {
  const out = { live: [], movie: [], series: [] };
  for (const c of list) { c.name = nm(c.name); c.kind = c.kind || kindOf(c); out[c.kind].push(c); }
  return out;
}
const loadM3U = (text) => sortKinds(parseM3U(text));
async function start(sess) {
  ST.sess = sess;
  $('#auth').hidden = true; $('#app').hidden = false; skeleton();
  const items = sess.mode === 'x' ? await loadXtream(sess) : sess.items ? sortKinds(sess.items) : loadM3U(sess.text || '');
  if (!(items.live.length + items.movie.length + items.series.length)) throw new Error('Nenhum canal encontrado nesta lista.');
  ST.items = items; go('home');
}

/* ---------- interface ---------- */
const art = (c) => {
  const d = h('div', { class: 'art' }, h('span', {}, c.name.slice(0, 2).toUpperCase()));
  if (isImg(c.logo)) { const i = new Image(); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; i.onerror = () => i.remove(); i.src = imgSrc(c.logo); d.append(i); }
  return d;
};
const card = (c) => h('button', { class: 'cardb ' + c.kind, type: 'button', onclick: () => open(c) }, art(c), h('b', {}, c.name));
const row = (k) => {
  const a = ST.items[k]; if (!a.length) return '';
  return h('section', {}, h('div', { class: 'rowh' }, h('h2', {}, KIND[k]), h('button', { class: 'link', type: 'button', onclick: () => go(k) }, 'Ver tudo')),
    h('div', { class: 'rail' }, ...a.slice(0, 24).map(card)));
};
function hero() {
  const f = [...ST.items.movie, ...ST.items.series, ...ST.items.live].filter((c) => isImg(c.logo)).slice(0, 6);
  if (!f.length) return '';
  const rail = h('div', { class: 'slides', tabindex: '0', 'aria-label': 'Indicações' }, ...f.map((c) => {
    const bg = h('div', { class: 'bg' }); bg.style.backgroundImage = `url(${JSON.stringify(imgSrc(c.logo))})`;
    return h('article', { class: 'slide' }, bg, h('div', { class: 'info glass' }, h('span', { class: 'kind' }, KIND[c.kind]), h('h2', {}, c.name),
      h('button', { class: 'btn', type: 'button', onclick: () => open(c) }, c.sid ? 'Ver episódios' : 'Assistir')));
  }));
  const n = h('span', {}, `1 de ${f.length}`);
  const mv = (d) => () => rail.scrollBy({ left: d * rail.clientWidth, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  rail.addEventListener('scroll', () => { n.textContent = `${Math.round(rail.scrollLeft / rail.clientWidth) + 1} de ${f.length}`; });
  return h('section', { class: 'hero' }, rail, h('div', { class: 'hc glass' }, n,
    h('button', { type: 'button', 'aria-label': 'Anterior', onclick: mv(-1) }, '‹'), h('button', { type: 'button', 'aria-label': 'Próxima', onclick: mv(1) }, '›')));
}
function skeleton() { $('#main').replaceChildren(h('div', { class: 'rail', role: 'status', 'aria-label': 'Carregando sua lista' }, ...Array.from({ length: 8 }, () => h('div', { class: 'skel' })))); }

function go(tab) {
  ST.tab = tab;
  document.querySelectorAll('#nav [data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab));
  const m = $('#main');
  if (tab === 'home') return m.replaceChildren(hero(), row('live'), row('movie'), row('series'));
  const all = ST.items[tab]; let q = '', n = 60;
  const grid = h('div', { class: 'grid ' + tab }), more = h('button', { class: 'btn ghost', type: 'button', hidden: '', onclick: () => { n += 60; fill(); } }, 'Mostrar mais');
  const fill = () => {
    const v = q ? all.filter((c) => (c._n ??= c.name.toLowerCase()).includes(q)) : all;
    grid.replaceChildren(...(v.length ? v.slice(0, n).map(card) : [h('p', { class: 'empty' }, all.length ? 'Nada encontrado para essa busca.' : `Sua lista não tem itens em ${KIND[tab]}.`)]));
    more.hidden = v.length <= n;
  };
  let t; const s = h('input', { type: 'search', placeholder: `Buscar em ${KIND[tab]}`, 'aria-label': `Buscar em ${KIND[tab]}`, oninput: (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim().toLowerCase(); n = 60; fill(); }, 150); } });
  m.replaceChildren(h('h1', {}, KIND[tab]), h('div', { class: 'tools' }, s), grid, more); fill();
}

/* ---------- reprodução ---------- */
const pl = $('#pl'), ov = $('#ov'), video = $('#video');
const say = (t, e = false) => { ov.textContent = t; ov.classList.toggle('e', e); };
const why = (e) => e?.message === 'mixed' ? 'Este canal usa http:// e o site está em https://, então o navegador bloqueia.' : 'Não foi possível reproduzir. O canal pode estar offline, bloqueado por CORS ou em formato não suportado pelo navegador.';
function play(title, url) {
  $('#plt').textContent = title; say('Carregando…'); pl.showModal();
  player.play(video, url, (e) => say(why(e), true)).catch((e) => say(why(e), true));
}
video.addEventListener('playing', () => say(''));
video.addEventListener('waiting', () => say('Carregando…'));
pl.addEventListener('close', () => player.stop(video));
$('#plx').onclick = () => pl.close();
async function open(c) {
  if (!c.sid) return play(c.name, c.url);
  const d = $('#ep'), box = $('#epl'); $('#ept').textContent = c.name; box.replaceChildren(h('p', { role: 'status' }, 'Carregando episódios…')); d.showModal();
  try {
    const { base, u, p, q } = ST.api, info = await q(`get_series_info&series_id=${c.sid}`), btns = [];
    for (const [s, eps] of Object.entries(info.episodes || {})) for (const e of eps)
      btns.push(h('button', { type: 'button', onclick: () => { d.close(); play(`${c.name} · T${s} E${e.episode_num}`, `${base}/series/${encodeURIComponent(u)}/${encodeURIComponent(p)}/${e.id}.${e.container_extension || 'mp4'}`); } }, `T${s} E${e.episode_num} — ${e.title || 'Episódio'}`));
    box.replaceChildren(...(btns.length ? btns : [h('p', {}, 'Nenhum episódio disponível.')]));
  } catch { box.replaceChildren(h('p', { class: 'err' }, 'Não foi possível carregar os episódios. Tente de novo.')); }
}
$('#epx').onclick = () => $('#ep').close();

/* ---------- login ---------- */
let mode = 'x';
const setMode = (m) => { mode = m; $('#t-x').setAttribute('aria-selected', m === 'x'); $('#t-m').setAttribute('aria-selected', m === 'm'); $('#p-x').hidden = m !== 'x'; $('#p-m').hidden = m !== 'm'; $('#err').textContent = ''; };
$('#t-x').onclick = () => setMode('x'); $('#t-m').onclick = () => setMode('m');
document.querySelectorAll('#nav [data-tab]').forEach((b) => b.addEventListener('click', () => { go(b.dataset.tab); $('#main').focus({ preventScroll: true }); }));
$('#out').onclick = async () => { await idbSet('session', null); location.reload(); };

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
    await start(sess); fails = 0; $('#pwd').value = ''; $('#mf').value = '';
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
  runSplash(sp, { reduced, onExit: () => { exited = true; afterExit.splice(0).forEach((f) => f()); } }).catch(() => { sp.remove(); exited = true; afterExit.splice(0).forEach((f) => f()); });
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
    try { await start(sess); return; } catch (x) { $('#app').hidden = true; return showLogin(x.message); }
  }
  showLogin();
})();
