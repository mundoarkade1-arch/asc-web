// Tela de Configurações: listas salvas, reprodução, desempenho, diagnóstico, dados e versão.
// Só monta a tela; quem grava e troca de lista é o app.js (recebe as ações em `act`).
import { BUF, FMT, DEINT, cfg, setCfg, hostOf } from './settings.js';
import { VERSION, BUILT, LIBS } from './version.js';

const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) { if (n.startsWith('on')) e.addEventListener(n.slice(2), v); else if (v !== false && v != null) e.setAttribute(n, v === true ? '' : v); }
  e.append(...k.flat().filter((x) => x != null && x !== false));
  return e;
};
const sec = (title, ...k) => h('section', { class: 'cfg-sec' }, h('h2', {}, title), ...k);
const btn = (t, f, cls = 'btn ghost') => h('button', { type: 'button', class: cls, onclick: f }, t);

function radios(name, legend, opts, cur, pick, hint) {
  const hn = h('p', { class: 'cfg-hint' }, hint?.(cur) || '');
  return h('fieldset', { class: 'cfg-fs' }, h('legend', {}, legend),
    h('div', { class: 'cfg-opts' }, ...Object.entries(opts).map(([v, l]) => h('label', { class: 'cfg-opt' },
      h('input', { type: 'radio', name, value: v, checked: v === cur, onchange: () => { pick(v); hn.textContent = hint?.(v) || ''; } }), h('span', {}, l)))), hn);
}
const check = (label, on, pick, sub) => h('label', { class: 'chk cfg-chk' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => pick(e.target.checked) }), h('span', {}, label, sub ? h('small', {}, sub) : null));

/** Teste do proxy: 5 idas e voltas ao Worker. Mostra o data center da Cloudflare que atende você (se for longe, o vídeo demora mais). */
export async function pingProxy(n = 5) {
  const t = []; let info = {};
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const r = await fetch('/proxy?ping=1&_=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('O proxy respondeu ' + r.status);
    info = await r.json(); t.push(performance.now() - a);
  }
  t.sort((x, y) => x - y);
  return { med: Math.round(t[t.length >> 1]), min: Math.round(t[0]), max: Math.round(t[t.length - 1]), ...info };
}
/** Compara a versão publicada com a que está rodando nesta página. */
export async function latestVersion() {
  const r = await fetch('assets/js/version.js?_=' + Date.now(), { cache: 'no-store' });
  const m = /VERSION\s*=\s*'([^']+)'/.exec(await r.text());
  if (!m) throw new Error('não consegui ler a versão');
  return m[1];
}

export function buildConfig({ lists, activeId, msg, act }) {
  const c = cfg();
  const root = h('div', { class: 'cfg' }, h('h1', { class: 'cfg-h' }, 'Configurações'));
  if (msg) root.append(h('p', { class: 'cfg-msg', role: 'status' }, msg));

  /* ----- listas ----- */
  let editing = null, removing = null;
  const box = h('div', { class: 'cfg-lists' });
  const draw = () => {
    box.replaceChildren(...(lists.length ? lists.map((l) => {
      const on = l.id === activeId;
      const meta = l.mode === 'x' ? `${hostOf(l.base)} · usuário ${l.u}` : `Lista M3U · ${(l.n || 0).toLocaleString('pt-BR')} itens`;
      if (editing === l.id) {
        const inp = h('input', { type: 'text', value: l.name, maxlength: '40', 'aria-label': 'Novo nome da lista' });
        const save = () => { editing = null; act.rename(l.id, inp.value); };
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { editing = null; draw(); } });
        setTimeout(() => inp.focus(), 0);
        return h('div', { class: 'cfg-list' }, h('div', { class: 'cfg-row' }, inp), h('div', { class: 'cfg-acts' }, btn('Salvar', save, 'btn'), btn('Cancelar', () => { editing = null; draw(); })));
      }
      return h('div', { class: 'cfg-list', 'data-on': on ? '1' : null },
        h('div', { class: 'cfg-row' }, h('strong', {}, l.name), on ? h('span', { class: 'cfg-badge' }, 'Em uso') : null), h('small', { class: 'cfg-meta' }, meta),
        h('div', { class: 'cfg-acts' },
          on ? null : btn('Usar esta lista', () => act.use(l.id), 'btn'),
          btn('Renomear', () => { editing = l.id; draw(); }),
          removing === l.id ? btn('Confirmar: remover', () => act.del(l.id), 'btn ghost danger') : btn('Remover', () => { removing = l.id; draw(); })));
    }) : [h('p', { class: 'cfg-hint' }, 'Nenhuma lista salva neste aparelho. Entre com “Manter conectado” marcado para guardar.')]));
  };
  draw();
  root.append(sec('Listas', h('p', { class: 'cfg-hint' }, 'Guarde várias contas e troque entre elas sem digitar tudo de novo. Usuário e senha ficam só neste navegador.'), box, h('div', { class: 'cfg-acts' }, btn('Adicionar lista', () => act.add(), 'btn'))));

  /* ----- reprodução ----- */
  root.append(sec('Reprodução ao vivo',
    radios('buf', 'Estoque de segurança', Object.fromEntries(Object.entries(BUF).map(([k, v]) => [k, v.label])), c.buf, (v) => setCfg({ buf: v }), (v) => BUF[v]?.hint),
    radios('fmt', 'Formato preferido do canal', FMT, c.fmt, (v) => setCfg({ fmt: v }), (v) => (v === 'auto' ? 'O site escolhe e lembra o que funcionou em cada canal.' : 'Tenta este formato primeiro; se falhar, usa o outro.')),
    radios('deint', 'Desentrelaçar a imagem', DEINT, c.deint, (v) => setCfg({ deint: v }), (v) => ({ auto: 'Liga sozinho só nos canais em que o site detectar imagem entrelaçada (efeito de “pente”/piscando em movimento). Comum em canais adultos e 24 h.', on: 'Aplica em todos os canais ao vivo. Pode pesar em aparelho fraco.', off: 'Nunca aplica.' })[v]),
    check('Mostrar detalhes da reprodução', c.dbg, (v) => setCfg({ dbg: v }), 'Painel com formato, estoque à frente, velocidade de download e travadas (também abre tocando no nome do canal).')));

  /* ----- desempenho ----- */
  root.append(sec('Desempenho', check('Modo leve', c.lite, (v) => { setCfg({ lite: v }); document.documentElement.classList.toggle('lite', v); }, 'Desliga desfoques e animações. Ajuda em TV box e aparelhos fracos.')));

  /* ----- diagnóstico ----- */
  const out = h('p', { class: 'cfg-hint', role: 'status' }, 'Mede o tempo de resposta do proxy e mostra qual data center da Cloudflare atende você.');
  const pb = btn('Testar proxy', async () => {
    pb.disabled = true; out.textContent = 'Testando…';
    try { const r = await pingProxy(); out.textContent = `Resposta do proxy: ${r.med} ms (melhor ${r.min}, pior ${r.max}). Data center: ${r.colo || 'desconhecido'}${r.country ? ' · ' + r.country : ''}. Versão do proxy: ${r.v ?? '?'}.`; }
    catch (e) { out.textContent = 'Não consegui falar com o proxy: ' + (e.message || 'erro de rede'); }
    pb.disabled = false;
  });
  const rep = h('p', { class: 'cfg-hint cfg-diag', role: 'status' }, 'Testa a conta, um canal e um filme pelo proxy e mostra o que o provedor respondeu. Feche o player antes (o teste usa uma tela do provedor por alguns segundos).');
  const db = btn('Diagnóstico de canais e filmes', async () => {
    db.disabled = true;
    try { await act.diag((t) => { rep.textContent = t; }); } catch (e) { rep.textContent = 'O diagnóstico falhou: ' + (e.message || 'erro'); }
    db.disabled = false;
  });
  root.append(sec('Diagnóstico', out, h('div', { class: 'cfg-acts' }, pb), rep, h('div', { class: 'cfg-acts' }, db)));

  /* ----- dados ----- */
  root.append(sec('Dados neste aparelho', h('div', { class: 'cfg-acts' },
    btn('Esquecer formatos lembrados', () => act.clearFormats()), btn('Limpar catálogos salvos', () => act.clearCatalog()),
    btn('Apagar tudo e sair', () => act.wipe(), 'btn ghost danger'))));

  /* ----- sobre ----- */
  const up = h('p', { class: 'cfg-hint', role: 'status' });
  const ub = btn('Verificar atualização', async () => {
    ub.disabled = true; up.textContent = 'Verificando…';
    try { const v = await latestVersion(); if (v === VERSION) up.textContent = 'Você está na versão mais recente.'; else { up.textContent = `Há uma versão nova (${v}). Atualizando…`; setTimeout(() => location.reload(), 600); } }
    catch (e) { up.textContent = 'Não consegui verificar: ' + (e.message || 'erro de rede'); }
    ub.disabled = false;
  });
  root.append(sec('Sobre', h('dl', { class: 'cfg-about' }, h('dt', {}, 'Versão do site'), h('dd', {}, `${VERSION} (${BUILT})`), h('dt', {}, 'Bibliotecas'), h('dd', {}, LIBS)), up, h('div', { class: 'cfg-acts' }, ub)));
  return root;
}
