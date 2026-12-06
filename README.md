# ASC Player

Player web para listas IPTV: TV ao vivo, filmes e séries. Site estático, sem build.

- Entrada por **Conta IPTV** (servidor, usuário e senha no formato Xtream) ou **Lista M3U** (endereço ou arquivo).
- Os dados ficam salvos só no navegador; "Sair" apaga.
- Servidores `http://` (a maioria das listas IPTV) passam pelo proxy do próprio site (`functions/proxy.js`, Cloudflare Pages Functions, rota `/proxy`), o que também evita bloqueio por CORS. Servidores `https://` vão direto. hls.js e mpegts.js vêm do jsDelivr.
- O app não fornece canais.

## Abertura (splash)
- Animação Lottie (`assets/anim/loading.json`) tocada em canvas por um player mínimo próprio (`assets/js/lottie-mini.js`, sem dependências nem CDN). A logo do app (símbolo `#lg`) substitui a peça do Lottie e a linha usa a cor da marca (`--ac`).
- Sequência: queda e "corte" da linha (1 s) → logo assenta no centro (0,65 s) → nome da marca (0,45 s) → fade (0,4 s). Total ≈ 2,6 s.
- Toca **toda vez que a página abre** e, ao terminar, aparece o login (ou o app, se houver sessão salva). Com `prefers-reduced-motion` mostra só a logo parada (~0,7 s). Se o JSON não carregar, mostra a logo parada e segue.
- Não bloqueia o app: a sessão salva e a lista carregam em paralelo, por trás do overlay.
- O player mínimo cobre só o que este arquivo usa (formas, traço, polígono, degradê, curvas bézier). Para trocar por outra animação mais complexa, use lottie-web (build light) ou dotLottie em `assets/vendor/` e ajuste `splash.js`.
- Testes: `node --test tests/lottie-mini.test.mjs`.

## Segurança e privacidade
- **Cabeçalhos** (`_headers`, Cloudflare): CSP restritiva, sem iframe (clickjacking), `nosniff`, sem referrer, HSTS. A mesma CSP vai em `<meta>` como reserva (sem `frame-ancestors`).
- **Entrada não confiável:** nomes e logos da lista são inseridos só como texto/URL validada (`https`, sem usuário:senha embutido); limites de linha e de itens (500 mil); listas M3U grandes (100 MB ou mais) são lidas aos poucos (streaming), sem travar a página; consultas com timeout e sem cookies.
- **Credenciais:** só ficam salvas se marcar “Manter conectado”; “Sair” apaga. Ficam em texto no armazenamento do navegador (sem servidor próprio, não há como proteger melhor). Use um computador de confiança. Cinco erros seguidos bloqueiam o botão por 30 s (só no navegador; não substitui limite do provedor).
- **Terceiros:** fontes do sistema (sem Google Fonts). hls.js e mpegts.js vêm do jsDelivr com versão fixa, **sem hash SRI** ainda. Para eliminar esse risco, baixe os dois arquivos para `assets/vendor/`, troque as URLs em `assets/js/player.js` e remova `https://cdn.jsdelivr.net` da CSP.
- Não há analytics, cookies nem anúncios.

## Proxy para servidores http
- **Hospedagem: Cloudflare Worker com arquivos estáticos** (`wrangler.jsonc` + `worker.js`; `.assetsignore` impede que código do Worker vire arquivo público). O deploy é o padrão do Workers Builds (`npx wrangler deploy`), sem build command. A pasta `functions/` serve de módulo para o Worker e também funciona em Cloudflare Pages.
- Só GET/HEAD e só chamadas do próprio site (cabeçalho `Sec-Fetch-Site: same-origin`; navegadores muito antigos, como Safari < 16.4, não funcionam com servidores http). Recusa endereços locais/privados e URLs com usuário:senha embutido.
- Respostas que não são vídeo/áudio/imagem saem como `text/plain` com CSP `sandbox`. Playlists HLS (.m3u8) têm segmentos e chaves reescritos para continuar no proxy; redirecionamentos voltam ao proxy.
- **Privacidade e custo:** usuário e senha do servidor IPTV e o vídeo passam pelo seu Cloudflare (a função não registra nada). Isso consome a cota de requisições do plano. Recomenda-se uma regra de rate limiting para `/proxy` no painel do Cloudflare, pois quem forjar o cabeçalho (fora de um navegador) poderia usar o proxy.
- Localmente, rode `npx wrangler dev` (com a variável `ASC_ALLOW_PRIVATE=1` para acessar servidores em 127.0.0.1). Hospedagens sem Workers/Pages Functions (ex.: GitHub Pages) não terão o proxy.
- Testes: `node --test tests/lottie-mini.test.mjs tests/proxy.test.mjs tests/worker.test.mjs`.

## Listas grandes
- M3U por arquivo ou endereço é lido em streaming (`parseM3UStream` em `assets/js/m3u.js`); o botão mostra o progresso. Sem limite de MB; o teto é de 500 mil itens (aviso na tela se passar).
- Com "Manter conectado", a lista já processada (e não o texto bruto) fica no IndexedDB, então reabrir é rápido.
- O proxy (`functions/proxy.js`) não carrega listas grandes inteiras na memória do Worker.
- Testes: `node --test tests/*.mjs`.
