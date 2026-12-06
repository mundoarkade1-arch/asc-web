import { parseM3U } from './m3u.js';
import { idbGet, idbSet } from './storage.js';
import * as player from './player.js';

const PAGE = 100;
const $ = (id) => document.getElementById(id);
const S = { all: [], favs: new Set(), q: '', group: '', tab: 'all', shown: PAGE, cur: null, tok: 0 };
const video = $('video'), ov = $('overlay'), list = $('list');

const say = (t, err = false) => { ov.hidden = !t; ov.textContent = t; ov.classList.toggle('err', err); };
const explain = (e) => e?.message === 'mixed'
  ? 'Este canal usa http:// e o site está em https://, então o navegador bloqueia. Escolha um canal https.'
  : 'Não foi possível reproduzir este canal. Ele pode estar offline, bloqueado por CORS pelo provedor ou em formato que o navegador não suporta.';

const view = () => {
  const q = S.q.toLowerCase();
  return S.all.filter((c) => (S.tab === 'all' || S.favs.has(c.url)) && (!S.group || c.group === S.group) && (!q || c.name.toLowerCase().includes(q)));
};

function render() {
  const v = view(), f = document.createDocumentFragment();
  if (!v.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = S.all.length ? 'Nenhum canal encontrado.' : 'Nenhuma lista carregada. Use “Carregar lista”.';
    f.append(li);
  }
  for (const c of v.slice(0, S.shown)) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.className = 'item'; b.type = 'button'; b.dataset.id = c.id;
    if (S.cur === c) b.setAttribute('aria-current', 'true');
    if (/^https?:\/\//i.test(c.logo)) {
      const i = new Image();
      i.className = 'logo'; i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer';
      i.onerror = () => i.remove(); i.src = c.logo; b.append(i);
    }
    const m = document.createElement('span'), n = document.createElement('b'), g = document.createElement('small');
    m.className = 'meta';
    n.textContent = (S.favs.has(c.url) ? '★ ' : '') + c.name;
    g.textContent = c.group;
    m.append(n, g); b.append(m); li.append(b); f.append(li);
  }
  list.replaceChildren(f);
  $('more').hidden = v.length <= S.shown;
}

function syncFav() {
  const b = $('btnFav'), on = !!S.cur && S.favs.has(S.cur.url);
  b.disabled = !S.cur; b.setAttribute('aria-pressed', on); b.textContent = on ? '★ Favorito' : '☆ Favoritar';
}

async function select(c) {
  const t = ++S.tok;
  S.cur = c;
  list.querySelector('[aria-current]')?.removeAttribute('aria-current');
  list.querySelector(`[data-id="${c.id}"]`)?.setAttribute('aria-current', 'true');
  $('nowTitle').textContent = c.name; $('nowGroup').textContent = c.group;
  syncFav(); say('Carregando…');
  try { await player.play(video, c.url, (e) => { if (t === S.tok) say(explain(e), true); }); }
  catch (e) { if (t === S.tok) say(explain(e), true); }
}

function apply(text) {
  const ch = parseM3U(text);
  if (!ch.length) throw new Error('Nenhum canal encontrado. Confirme que é uma lista M3U/M3U8 válida.');
  const m = new Map();
  for (const c of ch) m.set(c.group, (m.get(c.group) || 0) + 1);
  $('group').replaceChildren(
    new Option(`Todas as categorias (${ch.length})`, ''),
    ...[...m].sort((a, b) => a[0].localeCompare(b[0])).map(([g, n]) => new Option(`${g} (${n})`, g)),
  );
  Object.assign(S, { all: ch, group: '', shown: PAGE, cur: null });
  render(); syncFav();
}

list.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-id]');
  if (b) select(S.all[+b.dataset.id]);
});
$('more').onclick = () => { S.shown += PAGE; render(); };
$('group').onchange = (e) => { S.group = e.target.value; S.shown = PAGE; render(); };
let timer;
$('search').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { S.q = e.target.value.trim(); S.shown = PAGE; render(); }, 150); };
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  S.tab = t.dataset.tab; S.shown = PAGE;
  document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', x === t));
  render();
}));
$('btnFav').onclick = () => {
  const u = S.cur?.url; if (!u) return;
  S.favs.has(u) ? S.favs.delete(u) : S.favs.add(u);
  idbSet('favs', [...S.favs]); syncFav();
  const y = list.scrollTop; render(); list.scrollTop = y;
};
video.addEventListener('playing', () => say(''));
video.addEventListener('waiting', () => S.cur && say('Carregando…'));
video.addEventListener('error', () => S.cur && say(explain(), true));

$('btnLoad').onclick = () => { $('msg').textContent = ''; $('dlg').showModal(); };
$('btnClear').onclick = async () => {
  if (!confirm('Apagar a lista e os favoritos salvos neste navegador?')) return;
  await Promise.all([idbSet('playlist', null), idbSet('favs', null)]);
  location.reload();
};
$('ok').addEventListener('click', async (e) => {
  e.preventDefault();
  const msg = $('msg'); msg.textContent = '';
  try {
    let text = $('paste').value.trim();
    const f = $('file').files[0], u = $('url').value.trim();
    if (!text && f) text = await f.text();
    if (!text && u) {
      if (!/^https?:\/\//i.test(u)) throw new Error('Informe uma URL http(s) válida.');
      try {
        const r = await fetch(u, { referrerPolicy: 'no-referrer' });
        if (!r.ok) throw 0;
        text = await r.text();
      } catch { throw new Error('Não consegui baixar a lista (o servidor pode bloquear acesso direto do navegador — CORS). Baixe o arquivo e use a opção de arquivo, ou cole o conteúdo.'); }
    }
    if (!text) throw new Error('Informe uma URL, escolha um arquivo ou cole o conteúdo.');
    if (text.length > 40e6) throw new Error('Lista grande demais (máx. ~40 MB).');
    apply(text);
    await idbSet('playlist', text);
    $('dlg').close();
  } catch (err) { msg.textContent = err.message; }
});

(async () => {
  const [t, f] = await Promise.all([idbGet('playlist'), idbGet('favs')]);
  S.favs = new Set(f || []);
  if (t) { try { apply(t); return; } catch { /* lista salva inválida */ } }
  render();
})();
