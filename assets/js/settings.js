// Preferências do usuário (localStorage; nunca guardam usuário/senha) e funções puras das listas salvas.
// As listas em si (com usuário e senha do provedor) ficam no IndexedDB, como a sessão já ficava (ver README, "Credenciais").

/* Estoque de segurança do canal ao vivo: quantos segundos de vídeo juntar antes de tocar (e depois de cada parada). */
export const BUF = {
  low: { label: 'Baixo atraso', sec: 0, hint: 'Toca assim que chega. Fica colado no ao vivo, mas qualquer oscilação da rede vira travada.' },
  balanced: { label: 'Equilibrado', sec: 3, hint: 'Junta uns 3 s antes de tocar. Absorve a maioria das oscilações; o canal fica ~3 s atrás do ao vivo.' },
  safe: { label: 'Estável', sec: 8, hint: 'Junta uns 8 s antes de tocar. Para rede ruim ou provedor lento; abre mais devagar e fica ~8 s atrás do ao vivo.' },
};
export const FMT = { auto: 'Automático', ts: '.ts (fluxo contínuo)', m3u8: '.m3u8 (HLS)' };
export const DEINT = { auto: 'Automático', on: 'Sempre', off: 'Desligado' };   // desentrelaçar a imagem (canais 1080i/576i com "pente")
export const DEFAULTS = Object.freeze({ buf: 'balanced', fmt: 'auto', deint: 'auto', dbg: false, lite: false });
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const KEY = 'asc_cfg';

/** Aceita só valores conhecidos: o que estiver estragado no armazenamento volta ao padrão. */
export function sanitize(o) {
  const c = o && typeof o === 'object' ? o : {};
  return { buf: has(BUF, c.buf) ? c.buf : DEFAULTS.buf, fmt: has(FMT, c.fmt) ? c.fmt : DEFAULTS.fmt, deint: has(DEINT, c.deint) ? c.deint : DEFAULTS.deint, dbg: c.dbg === true, lite: c.lite === true };
}
let fallback = null;   // navegador sem armazenamento: a escolha vale só até recarregar a página
export function cfg() {
  try { const raw = localStorage.getItem(KEY); if (raw != null) return sanitize(JSON.parse(raw)); } catch { /* sem armazenamento ou JSON ruim: usa o padrão */ }
  return fallback ? { ...fallback } : sanitize({});
}
export function setCfg(patch) {
  const n = sanitize({ ...cfg(), ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(n)); fallback = null; } catch { fallback = n; }
  return n;
}

/* ---------- listas salvas (funções puras; a gravação é do app.js) ---------- */
const nm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
export const hostOf = (base) => { try { return new URL(base).host; } catch { return String(base || ''); } };
export const newId = () => { try { return crypto.randomUUID().replace(/-/g, '').slice(0, 12); } catch { return Math.random().toString(36).slice(2, 14).padEnd(12, '0'); } };
/** Nome mostrado. Listas salvas antes desta versão guardavam o endereço do servidor como nome: mostra o usuário no lugar. */
export const shownName = (l) => (l.mode === 'x' && l.name === hostOf(l.base) ? String(l.u) : l.name);
const same = (a, b) => a.mode === 'x' && b.mode === 'x' && a.base === b.base && a.u === b.u;

/** Entrada da biblioteca a partir de uma sessão. M3U guarda só a contagem; os itens ficam à parte (`lst:<id>`). */
export function entryOf(sess, id, name) {
  if (sess.mode === 'x') return { id, mode: 'x', name: nm(name) || String(sess.u), base: sess.base, u: sess.u, p: sess.p };
  return { id, mode: 'm', name: nm(name) || 'Lista M3U', n: sess.items?.length || 0 };
}
/** Põe a lista na biblioteca: a mesma conta (servidor + usuário) é atualizada no lugar; lista nova vai para o fim (a ordem não muda sozinha). */
export function upsert(lists, sess, { id, name } = {}) {
  const arr = Array.isArray(lists) ? lists : [];
  const i = arr.findIndex((x) => (id && x.id === id) || same(x, sess));
  const entry = entryOf(sess, arr[i]?.id || id || newId(), name || arr[i]?.name);
  if (i < 0) return { entry, lists: [...arr, entry] };
  return { entry, lists: arr.map((x, k) => (k === i ? entry : x)) };
}
export const rename = (lists, id, name) => (nm(name) ? lists.map((x) => (x.id === id ? { ...x, name: nm(name) } : x)) : lists);
export const remove = (lists, id) => lists.filter((x) => x.id !== id);
/** Sessão que o app usa a partir de uma entrada (M3U precisa dos itens). */
export const sessOf = (e, items) => (e.mode === 'x' ? { id: e.id, mode: 'x', base: e.base, u: e.u, p: e.p } : { id: e.id, mode: 'm', items });
/** O que fica gravado como "sessão ativa": M3U só guarda a referência (os itens já estão em `lst:<id>`, sem duplicar dezenas de MB). */
export const activeRef = (s) => (s.mode === 'm' ? { id: s.id, mode: 'm' } : s);
