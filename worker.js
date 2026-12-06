// Entrada do Cloudflare Worker: só /proxy passa por aqui; o resto do site é servido como arquivos estáticos.
import { onRequest } from './functions/proxy.js';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/proxy') return onRequest({ request, env });
    return env.ASSETS.fetch(request);
  },
};
