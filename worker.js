// Entrada do Cloudflare Worker: só /proxy passa por aqui; o resto do site é servido como arquivos estáticos.
// Arquivos internos (código do Worker, testes, configuração) respondem 404, mesmo se o .assetsignore faltar.
import { onRequest } from './functions/proxy.js';

const INTERNAL = /^\/(worker\.js|wrangler\.jsonc|README\.md|\.assetsignore|functions(\/|$)|tests(\/|$))/;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/proxy') return onRequest({ request, env });
    if (INTERNAL.test(pathname)) return new Response('Não encontrado', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' } });
    return env.ASSETS.fetch(request);
  },
};
