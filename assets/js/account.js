// Lê a conta Xtream (user_info) para escolher o formato do canal ao vivo e explicar erros 401/403 com o motivo real.
const low = (a) => (Array.isArray(a) ? a.map((x) => String(x).toLowerCase()) : []);

/** Formato do canal ao vivo: m3u8 se liberado (ou se a lista de formatos vier vazia); senão ts. */
export function liveExt(info) {
  const f = low(info?.user_info?.allowed_output_formats);
  return f.length && !f.includes('m3u8') && f.includes('ts') ? 'ts' : 'm3u8';
}

const STATUS = { expired: 'vencida', disabled: 'desativada', banned: 'bloqueada' };

/** Devolve o motivo (texto em português) se a conta explica a recusa, ou '' se a conta parece normal. */
export function accountProblem(info, nowSec = Date.now() / 1000) {
  const u = info?.user_info; if (!u) return '';
  const st = String(u.status || '').toLowerCase();
  if (st && st !== 'active') return `Sua conta aparece como ${STATUS[st] || '“' + u.status + '”'} no provedor. Fale com o provedor.`;
  const exp = Number(u.exp_date) || 0;
  if (exp && exp < nowSec) return `Sua conta venceu em ${new Date(exp * 1000).toLocaleDateString('pt-BR')}. Renove com o provedor.`;
  const max = Number(u.max_connections) || 0, act = Number(u.active_cons) || 0;
  if (max && act >= max) return `Limite de telas: ${act} de ${max} em uso agora. Se você não está assistindo em outro aparelho, espere uns 10 segundos: o provedor demora a liberar o canal anterior. Senão, feche o outro aparelho.`;
  return '';
}
