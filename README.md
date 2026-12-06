# ASC Player

Player web para listas IPTV: TV ao vivo, filmes e séries. Site estático, sem build.

- Entrada por **Conta IPTV** (servidor, usuário e senha no formato Xtream) ou **Lista M3U** (endereço ou arquivo).
- Os dados ficam salvos só no navegador; "Sair" apaga.
- Limitações: servidores `http://` não funcionam em site `https://`; alguns provedores bloqueiam acesso pelo navegador (CORS); hls.js e mpegts.js vêm do jsDelivr.
- O app não fornece canais.

## Segurança e privacidade
- **Cabeçalhos** (`_headers`, Cloudflare): CSP restritiva, sem iframe (clickjacking), `nosniff`, sem referrer, HSTS. A mesma CSP vai em `<meta>` como reserva (sem `frame-ancestors`).
- **Entrada não confiável:** nomes e logos da lista são inseridos só como texto/URL validada (`https`, sem usuário:senha embutido); limites de linha, itens (100 mil) e tamanho (~40 MB); consultas com timeout e sem cookies.
- **Credenciais:** só ficam salvas se marcar “Manter conectado”; “Sair” apaga. Ficam em texto no armazenamento do navegador (sem servidor próprio, não há como proteger melhor). Use um computador de confiança. Cinco erros seguidos bloqueiam o botão por 30 s (só no navegador; não substitui limite do provedor).
- **Terceiros:** fontes do sistema (sem Google Fonts). hls.js e mpegts.js vêm do jsDelivr com versão fixa, **sem hash SRI** ainda. Para eliminar esse risco, baixe os dois arquivos para `assets/vendor/`, troque as URLs em `assets/js/player.js` e remova `https://cdn.jsdelivr.net` da CSP.
- Não há analytics, cookies nem anúncios.
