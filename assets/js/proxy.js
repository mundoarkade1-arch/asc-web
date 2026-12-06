// Servidores http:// não podem ser acessados direto por um site https (conteúdo misto) nem costumam liberar CORS.
// Por isso passam pelo proxy do próprio site (functions/proxy.js). Endereços https:// vão direto.
export const viaProxy = (u) => (/^http:\/\//i.test(u) ? '/proxy?u=' + encodeURIComponent(u) : u);
