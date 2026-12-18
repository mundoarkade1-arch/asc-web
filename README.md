# ASC Player

Player web para listas IPTV: TV ao vivo, filmes e séries. Site estático, sem build.

- Entrada por **Conta IPTV** (servidor, usuário e senha no formato Xtream) ou **Lista M3U** (endereço ou arquivo).
- Os dados ficam salvos só no navegador; "Sair" apaga.
- Servidores `http://` (a maioria das listas IPTV) passam pelo proxy do próprio site (`functions/proxy.js`, rota `/proxy`), o que também evita bloqueio por CORS. Servidores `https://` vão direto. hls.js e mpegts.js ficam em `assets/vendor/`.
- O app não fornece canais.

## Pesquisa
- Na barra do topo, entre Séries e Configurações, a caixa "Pesquisar" (bloco "pesquisa da barra do topo" em `assets/js/app.js`) mostra sugestões enquanto você digita: até 5 em Canais, Séries e Filmes (quem começa com o texto vem primeiro; sem acento, sem maiúscula, sem adultos). Setas e Enter funcionam; Esc fecha. No celular a caixa fica numa faixa no topo.

## Abertura (splash)
- Repete o Lottie "ASC walk" (`assets/anim/loading.json`, já nas cores do site) com o lottie-web "light" hospedado em `assets/vendor/` (sem CDN), até o site carregar (mínimo ~2 s); depois some com um fade. Quem decide "pronto" é `siteReady` em `assets/js/splash.js`.
- Velocidade 1,8x (≈ 4,4 s). Quando termina, o overlay some e aparece o login (ou o app, se houver sessão salva). Toque ou tecla pula.
- Toca toda vez que a página abre. Com `prefers-reduced-motion`, ou se o Lottie falhar, mostra só a logo por ~1 s e segue. Tempo limite de segurança: 9 s.
- Não bloqueia o app: a sessão salva e a lista carregam em paralelo, por trás do overlay.

## Rolagem
- `assets/js/scroll.js`: roda do mouse com rolagem suave (só mouse de roda com "degraus"; touchpad e celular ficam nativos), setas nas pontas das fileiras e arraste com o mouse, botão "voltar ao topo" e hover desligado enquanto a página rola. Tudo isso desliga no Modo leve e com "reduzir movimento" no sistema.
- O fundo em degradê agora é uma camada fixa (`body::before` em `theme.css`); antes era `background: fixed`, que repintava a tela inteira a cada rolagem.
- "Mostrar mais" só acrescenta os itens novos, sem refazer a lista.

## Catálogo
- Filmes, séries e TV ao vivo são separados pela lista Xtream ou, no M3U, por endereço (`/movie/`, `/series/`), arquivo de vídeo e nome do grupo. Episódios "Nome S01E02" viram uma série só, com temporadas.
- Cada aba tem filtro por categoria (grupo da lista) e busca. O carrossel do início mostra só filmes e séries com capa.
- Visual: Bricolage Grotesque (títulos) + Instrument Sans (texto), ambas OFL, em `assets/fonts/`; tema Preto e Ciano em `assets/css/theme.css`.

## Segurança e privacidade
- **Cabeçalhos** (`_headers`, Cloudflare): CSP restritiva, sem iframe (clickjacking), `nosniff`, sem referrer, HSTS. A mesma CSP vai em `<meta>` como reserva (sem `frame-ancestors`).
- **Entrada não confiável:** nomes e logos da lista são inseridos só como texto/URL validada (`https`, sem usuário:senha embutido); limites de linha e de itens (500 mil); listas M3U grandes (100 MB ou mais) são lidas aos poucos (streaming), sem travar a página; consultas com timeout e sem cookies.
- **Credenciais:** só ficam salvas se marcar “Manter conectado”; “Sair” apaga. Ficam em texto no armazenamento do navegador (sem servidor próprio, não há como proteger melhor). Use um computador de confiança. Cinco erros seguidos bloqueiam o botão por 30 s (só no navegador; não substitui limite do provedor).
- **Terceiros:** fontes do sistema (sem Google Fonts). hls.js 1.5.17, mpegts.js 1.7.3 e lottie-web 5.12.2 ficam em `assets/vendor/` (sem CDN, sem script de terceiros em tempo de execução).
- Não há analytics, cookies nem anúncios.

## Proxy para servidores http
- **Hospedagem: Render (Node, plano grátis).** `server.mjs` serve o site e a rota `/proxy`; `package.json` tem o `npm start`. No Render: Web Service ligado a este repositório, branch `main`, Build `npm install`, Start `npm start`, Instance Type Free. Cada envio ao GitHub publica de novo sozinho. O plano grátis dorme após 15 min sem visitas (a 1ª abertura leva ~1 min) e tem limite mensal de banda. **Por que não Cloudflare:** o provedor IPTV recusava (403) os IPs do Cloudflare; no Render funciona. Qualquer outro host Node (Railway, VPS) serve com o mesmo `server.mjs`. Para rodar local: `npm start` (porta 10000; `PORT` muda).
- **Proteções do proxy:** limite por IP (4.000 pedidos/min e 80 conexões abertas; `ASC_RATE=0` desliga, outro número muda o limite); nomes que apontam para endereço interno (DNS) são recusados; os cabeçalhos de diagnóstico `x-asc-final/hops/ua/trace` (servidor do provedor) só saem com a variável `ASC_DEBUG=1`.
- Só GET/HEAD e só chamadas do próprio site (cabeçalho `Sec-Fetch-Site: same-origin`; navegadores muito antigos, como Safari < 16.4, não funcionam com servidores http). Recusa endereços locais/privados e URLs com usuário:senha embutido.
- Respostas que não são vídeo/áudio/imagem saem como `text/plain` com CSP `sandbox`. Playlists HLS (.m3u8) têm segmentos e chaves reescritos para continuar no proxy; redirecionamentos voltam ao proxy.
- **Privacidade e custo:** usuário e senha do servidor IPTV e o vídeo passam pelo seu Cloudflare (a função não registra nada). Isso consome a cota de requisições do plano. Recomenda-se uma regra de rate limiting para `/proxy` no painel do Cloudflare, pois quem forjar o cabeçalho (fora de um navegador) poderia usar o proxy.
- Localmente, rode `npx wrangler dev` (com a variável `ASC_ALLOW_PRIVATE=1` para acessar servidores em 127.0.0.1). Hospedagens sem Workers/Pages Functions (ex.: GitHub Pages) não terão o proxy.
- Testes: `node --test tests/*.mjs`.

## Listas grandes
- M3U por arquivo ou endereço é lido em streaming (`parseM3UStream` em `assets/js/m3u.js`); o botão mostra o progresso. Sem limite de MB; o teto é de 500 mil itens (aviso na tela se passar).
- Com "Manter conectado", a lista já processada (e não o texto bruto) fica no IndexedDB, então reabrir é rápido.
- O proxy (`functions/proxy.js`) não carrega listas grandes inteiras na memória do Worker.
- Testes: `node --test tests/*.mjs`.

## Reprodução
- O player tenta, em ordem, os métodos certos para o endereço e passa ao próximo se um falhar: `.mp4/.mkv/.avi…` direto no `<video>`; `.m3u8` por hls.js (depois `.ts`); `.ts` ou endereço sem extensão por mpegts.js (depois HLS).
- O proxy repassa como mídia o que o servidor IPTV entrega com tipo errado (`binary/octet-stream`, `text/html` em `.mkv`), sem liberar HTML comum.
- Se o navegador não tem o codec (HEVC, áudio AC3/DTS em `.mkv`), aparece uma mensagem explicando. Isso é limite do navegador, não da lista.

## Quando o canal dá erro 403 (provedor recusou)
O player descobre o motivo real antes de mostrar a mensagem:
- **Conta (Xtream):** consulta `user_info` e diz se a conta venceu, foi desativada ou estourou o limite de telas (`active_cons` x `max_connections`).
- **Formato:** o canal ao vivo usa `.m3u8` se a conta libera `m3u8`; se só libera `ts`, usa `.ts` (`allowed_output_formats`, em `assets/js/account.js`). Se o `.m3u8` falhar, o teste também olha o `.ts`.
- **Identificação (proxy):** se o provedor responde 401/403/461, o proxy tenta **uma vez** de novo identificando-se como VLC. Se também falhar, repassa o erro original.
- **Bloqueio por IP:** se a conta está em dia e mesmo assim o provedor recusa, ele provavelmente bloqueia o IP da hospedagem do site (foi o caso do Cloudflare). Soluções: trocar de hospedagem, entrar com o endereço `https://` do provedor (vai direto do navegador, sem proxy) ou usar o app nativo (TX9/celular).
- **Portas:** o proxy acessa portas como 8080 ou 25461 do provedor sem restrição.
- **Código 4 do navegador** não significa mais "codec" automaticamente: o navegador usa o mesmo código quando o servidor responde erro HTTP. O diagnóstico confere o servidor primeiro.
- **Troca de canal rápida:** respostas atrasadas de uma tentativa antiga são ignoradas (`player.js`), e erros fatais de mídia do hls.js ganham uma recuperação antes de passar ao próximo método.
- Logos e capas passam pelo cache do Cloudflare (24 h).

## Canais 24 horas, adultos e troca de canal (lógica do ASC DESK)

Trazido do aplicativo de Windows, onde resolveu canais 24 h / adultos travando e o erro "no terceiro canal já não abre":

- **Um canal por vez.** Cada canal aberto manda um número crescente (`c=<sessão>.<n>`) junto com todos os pedidos de vídeo. Quando o proxy recebe um número maior, **cancela tudo** do canal anterior; pedido atrasado de um canal já trocado é recusado sem sair para a internet. Ao fechar o player, o site avisa o proxy (`/proxy?release=`) para soltar o que sobrou. Servidores com 1 ou 2 telas por login deixam de recusar (403) o canal novo porque o antigo ficou pendurado, o que também explica filmes e séries dando 403 depois de assistir canais.
- **Canais lentos (24 h / adultos).** Detectados pelo nome/categoria (`24 horas`, `24h`, `24/7`, `loop`, `maratona`, `adulto`, `xxx`, `+18`...). Abrem pelo **.ts primeiro** (depois .m3u8), o proxy espera 20 s e repete uma vez, o buffer inicial é maior e o hls.js usa o perfil paciente. O formato que abriu fica lembrado por canal. Pedido do endereço do canal leva `f=1`: se o provedor responder 404/502/503/504 (canal ainda ligando, ou soltando o canal anterior), o proxy espera 1 s e 2 s e repete dentro da mesma conexão (trechos HLS não repetem). O hls.js espera 24 s pelo manifesto (mais que os 20 s do proxy) para não cancelar e pedir de novo.
- **Canal ao vivo não desiste.** Depois de abrir, se cair, aparece "Tentando reconectar… (tentativa n)" e ele reabre sozinho (espera 1,5 → 3 → 5 → 8 → 12 → 15 s, alternando .ts/.m3u8). Se a imagem congelar, o vigia recupera (hls.js/mpegts.js) e, se não voltar, reconecta. **A velocidade do vídeo é sempre 1x** (antes caía para 0,92x/0,97x e a imagem ficava em câmera lenta nos canais 24 h / adultos; agora só acelera 5% se o atraso passar de 20 s). Se o .ts parar 4 vezes em 60 s, o player troca uma vez para o .m3u8 (guarda mais vídeo à frente) e lembra isso para o canal. Se nada abrir em 3 voltas, aparecem os botões "Tentar de novo" e "Próximo canal".
- **Proxy.** Segue os redirecionamentos do provedor sozinho (mantendo `Range`, revalidando o host a cada passo e usando o endereço final nos links da playlist HLS), repete trechos HLS que caem no meio e tenta como VLC se o servidor recusar o navegador. Respostas de erro do próprio proxy trazem `x-asc-error` e `x-asc-why` (`timeout`, `net`, `stale`, `body`...).
- **Filme/série com 403.** Se o provedor recusar com a conta em dia, o site espera 4 s e tenta de novo uma vez antes de mostrar o erro (8 s e duas vezes no caso de "limite de telas").

Limite: o "um canal por vez" fica na memória do Worker, por sessão. Se o Cloudflare atender o mesmo usuário em outra instância, o cancelamento ainda vem do fechamento da conexão do navegador. Para testar: `node --test tests/*.mjs`.

## Visual e cor

Uma cor só em todo o app: **ciano `#00e5c7`** sobre preto azulado (60% `#050608` fundo, 30% `#0e1218` apoio, `#0a0d11` cartões, texto `#e8f1f2`). Ela marca só a ação principal, a seleção e o filtro ativo; o resto é neutro. Todos os contrastes passam de 4,5:1.
- Cor em um lugar só: `--ac` (e `--on`, o texto sobre ela) no topo de `assets/css/styles.css`. Trocando ali, muda o app inteiro.
- Ícone: `assets/favicon.svg` (aba do navegador), o símbolo `#lg` no `index.html` (logo no login e na barra), `assets/apple-touch-icon.png` (tela inicial do iPhone) e `theme-color`. A animação de abertura já vem recolorida no próprio `assets/anim/loading.json`.
- Sem degradês coloridos, brilhos ou lavagens de cor no fundo; semânticos (erro) suavizados dentro da paleta.

## Filmes e séries recusados (403)

Os canais passam pelo mesmo proxy e abrem, então quando só os filmes dão 403 o problema está no servidor de filmes do provedor. O site agora tenta, em ordem:
1. o proxy pede como player (`v=1`: Accept genérico, sem Accept-Language), depois como VLC e depois **sem o cabeçalho Range**;
2. se ainda for recusado, procura o endereço do mesmo filme/episódio na **lista do próprio servidor** (`get.php`, a que o DESK usa; alguns provedores entregam o filme em outro servidor, porta ou extensão) e toca com ele (`assets/js/vodfix.js`; lê a lista aos poucos e para ao achar);
3. por fim espera 4 s e tenta de novo (a tela pode estar presa) antes de mostrar o erro.

A mensagem final diz **qual servidor recusou** e depois de quantos redirecionamentos (`x-asc-final` / `x-asc-hops` / `x-asc-ua` no proxy). Se o servidor de filmes bloquear os IPs do Cloudflare de vez, o proxy não tem como contornar.

**Tocar direto do navegador (sem o proxy):** como o bloqueio é do proxy e não do aparelho, em filme/série `http://` o player tem duas formas, em ordem: (1) pelo proxy; (2) o próprio navegador pede o arquivo ao servidor (`raw` em `player.js`). O servidor passa a ser lembrado (`asc_vd` no navegador, só o servidor): se a forma direta funcionou, ela vai primeiro da próxima vez.
- O navegador só deixa o vídeo `http://` tocar num site `https://` se o usuário liberar **Conteúdo não seguro** para o site (Chrome/Edge: ícone à esquerda do endereço → Configurações do site → Conteúdo não seguro → Permitir; depois recarregar). Isso é regra do navegador e não dá para burlar por código. A mensagem de erro explica o passo e traz o botão de recarregar.
- Alternativas que não dependem dessa liberação: abrir o site por um endereço `http://` próprio (domínio personalizado, sem HSTS) ou rodar o proxy num servidor seu com IP que o provedor aceite (fora do Cloudflare).
- A busca no `get.php` ficou limitada a 25 s (antes 90 s) e não se repete na nova tentativa.
- CSP: `media-src` agora inclui `http:` (`index.html` e `_headers`).

## Categorias, busca e favoritos
- **Tudo à mão, sem janela.** Cada aba (TV ao vivo, Filmes, Séries) mostra direto, sob a busca, uma fileira de **assuntos** com a contagem (Todos, Favoritos, Jogos do dia, Canais 24 horas...). Ao tocar num assunto aparece logo abaixo a fileira com as **categorias dele** (ex.: em Canais 24 horas: Filmes, Séries, Desenhos...), e a lista vem separada por categoria, um bloco embaixo do outro (sem deslizar para o lado; só rolar a tela), com até 24 itens cada e o botão "Ver tudo" para abrir a categoria inteira (`browse` em `assets/js/app.js`). Passam de 12 categorias? Um botão "Mais N categorias" abre o resto ali mesmo.
- A busca acha **itens** (em todas as categorias) e também **categorias** com aquele nome, para pular direto.
- **Canais 24 horas** (só TV ao vivo): toda categoria com "24 horas", "24h", "24hs" ou "24/7" no nome vai para essa zona, mesmo que diga filmes, séries ou desenhos; as subcategorias são as da própria lista, com o "24 horas" tirado do rótulo ("24H | FILMES" vira "FILMES"). Canal que só tem "24 horas" no **nome**, numa categoria comum, também entra (na subcategoria 24 h de mesmo nome, ou numa nova). Adultos e Rádio continuam nas suas seções. Na lista M3U, grupo "24 horas filmes/séries" e qualquer endereço `/live/` são TV ao vivo (`kindOf`).
- As categorias são agrupadas **por assunto** (`assets/js/cats.js`). TV ao vivo: Jogos do dia, Canais abertos, Canais 24 horas, Documentários, Novelas, Filmes e séries, Esportes, Notícias, Infantil, Música, Outros canais e, por último, Rádio e Adultos. Filmes e Séries: Lançamentos primeiro, depois Streamings (Netflix, Disney, Max...) e gêneros (Ação e aventura, Terror e suspense, Comédia, Drama, Romance, Ficção e fantasia, Animação e infantil, Documentários, Nacionais; em Séries também Novelas e doramas e Animes), "Outras categorias" e Adultos por último. Dentro de cada assunto, BR vem primeiro. Para mudar a ordem ou os nomes, edite `LIVE`, `VOD` e `SERIES_EXTRA` em `cats.js`.
- **Player** (`assets/css/player.css`, controles em `assets/js/app.js`): em cima o nome do canal e o programa de agora; embaixo anterior / pausa / próximo, "AO VIVO" no lugar da barra (filme e série têm barra de posição), volume e tela cheia. Os botões somem sozinhos depois de 3,5 s com o vídeo rodando. Anterior / Próximo: canal ou filme vizinho da mesma categoria (volta ao começo depois do último); em série, o episódio anterior / seguinte (`peers` / `stepTo`). Ao vivo, pausar e continuar depois de 3 s reabre o canal para voltar ao ao vivo.
- **Grade de vidro** (o nome do canal ou da série, em cima do player, é o botão: tem uma seta para baixo; só TV ao vivo e série): canal = as categorias do servidor › canais; série = temporadas › episódios. Cada escolha abre uma coluna ao lado, com barra de rolar (cabem 20+ temporadas e 300 episódios). Os canais mostram o programa de agora. Na série, o topo mostra o nome da série e, embaixo, temporada, episódio e título. O vídeo continua passando por trás. O desfoque (`backdrop-filter`) só existe com a grade aberta e o Modo leve o desliga. Detalhes da reprodução: tecla `i`.
- **Guia de programação** (`assets/js/epg.js`, só contas Xtream: `get_short_epg`): agora e depois no player; no menu só pede o programa dos canais que aparecem na tela (4 pedidos ao mesmo tempo, lembrado por 2 min). Lista M3U não tem guia. Teste: `tests/epg.test.mjs`.
- **Episódios vistos** (só neste navegador, chave `seen` no IndexedDB): dourado = já assistido (passou de 90 % ou terminou), laranja = episódio atual, sem cor = ainda não viu.
- No Início: Jogos do dia, destaques, Favoritos, Canais abertos, Filmes, Séries e Esportes.
- A busca por nome procura em **todas** as categorias.
- **Favoritos:** estrela em cada item; guardados só no navegador (IndexedDB), por tipo + nome + categoria, sem a URL (que leva usuário e senha).
- **Limite de telas:** se o provedor diz que a única tela está em uso, o site espera e tenta de novo até 2 vezes (8 s); entre métodos de reprodução há uma pausa de 2,5 s.
- Visual: fundo com brilho suave, menu de vidro, cantos arredondados, animações leves (desligadas com `prefers-reduced-motion`). As fileiras de assuntos e categorias são botões com `aria-pressed`; o teclado mantém o foco ao trocar de categoria.

## Telas do provedor, carregamento e abertura
- **Canal ao vivo abre sem checagem prévia de telas** (era uma ida e volta ao provedor a cada canal). Se faltar tela, o provedor recusa e a repetição trata. **Passar canais rápido:** o site só vai ao provedor depois de 0,35 s parado no canal (`ZAP_MS`). Filmes, séries e novas tentativas conferem as telas (`active_cons` x `max_connections`), com limite de 3 s por consulta, e esperam até ~15 s o provedor liberar. A consulta de diagnóstico do erro é cancelada se o usuário troca de canal ou fecha o player (antes ela segurava uma tela no provedor).
- **Skeleton:** ao entrar, aparece na hora o esqueleto da página (destaque e 3 filas). Com "Manter conectado", o catálogo da última vez aparece em instantes e é trocado pelo do servidor quando ele responder (guardado no navegador; apagado em "Sair").
- **Abertura animada (Lottie):** agora toca mesmo quando o sistema está com "reduzir movimento"/animações desligadas (no Windows: Configurações > Acessibilidade > Efeitos visuais > Efeitos de animação). Se a animação falhar, o motivo aparece no console do navegador.


## Medir se o canal está liso
- Toque no título do canal (ou aperte **i**) com o player aberto: aparece formato, estoque de vídeo à frente, velocidade, travadas, reconexões e quadros perdidos (`info()` em `player.js`). Mande um print desse painel ao reportar travamento.
- hls.js e mpegts.js são baixados com a página parada depois do login (`preload()`), e `assets/vendor/` e `assets/fonts/` têm cache no navegador (`_headers`).
- Teste de navegador com provedor de mentira (zapping, 404, fechar o player) rodou fora do repositório; os testes do repositório são `node --test tests/*.mjs`.
## Configurações (aba "Config")
- **Listas salvas:** com "Manter conectado" marcado, cada conta/lista fica numa biblioteca no IndexedDB (`lists`; itens de M3U em `lst:<id>`). Dá para **usar** (trocar sem recarregar a página), **renomear**, **remover** e **adicionar** outra. Quem já tinha sessão salva antes das Configurações é migrado sozinho. "Sair" remove a lista em uso e, se sobrar outra salva, abre ela.
- **Reprodução:** estoque de segurança (Baixo atraso / Equilibrado / Estável), formato preferido (Automático / .ts / .m3u8) e painel de detalhes sempre ligado.
- **Desempenho:** Modo leve (sem desfoques e animações; ajuda em TV box).
- **Diagnóstico:** "Testar proxy" mede o tempo de resposta do Worker e mostra o data center da Cloudflare que atende você (`/proxy?ping=1`).
- **Dados e sobre:** esquecer formatos lembrados, limpar catálogos salvos, apagar tudo; versão do site (`assets/js/version.js`, **suba o número a cada publicação**), bibliotecas e "Verificar atualização".
- As preferências ficam em `localStorage` (`asc_cfg`), sem usuário nem senha. Código: `assets/js/settings.js` (preferências e funções puras das listas) e `assets/js/config.js` (tela).

## Fluidez do canal ao vivo
- **Causa do "câmera lenta/travando":** o `.ts` ao vivo tocava colado no ao vivo, com ~0 s de vídeo guardado. Se a rede entrega um pouco menos que o tempo real, ou oscila, cada soluço vira uma micro-parada.
- **Estoque de segurança** (`holdTarget`/`holdStep` em `player.js`): no `.ts`, o vídeo espera juntar 3 s (Equilibrado) ou 8 s (Estável) antes de tocar e depois de cada parada. Como o provedor continua mandando em tempo real, esperar N s cria N s de folga. A velocidade fica sempre 1x. Custo: o canal fica N s atrás do ao vivo. "Baixo atraso" volta ao comportamento antigo. No HLS a folga é o `liveSyncDurationCount` do hls.js (3/4/6 trechos).
- **Sem desfoque sobre o vídeo:** a barra do player não usa mais `backdrop-filter` (refazer o desfoque a cada quadro tira o vídeo da aceleração de hardware), e o site por trás do player é ocultado (`html.playing`).
- **Medido em simulação** (`tests/harness/`, provedor falso em MPEG-TS 720p com ffmpeg + `functions/proxy.js` real + Chromium; 40 s, provedor entregando a 92% do tempo real): janelas de 2 s tocando abaixo de 0,85x caíram de 161 (de 1018) para 0 e a pior velocidade percebida subiu de 0,34x para 0,98x. O tempo total parado é o mesmo (rede abaixo do tempo real é limite físico), mas vem como uma pausa limpa de rebuffer. Isso valida o mecanismo; **não** mede a rede real do seu provedor. Para isso use o painel de detalhes (Config > Mostrar detalhes) e veja se o estoque à frente fica perto do alvo.
- Rodar: `tests/harness/run.sh "rótulo" 40 '{"buf":"balanced"}'` (precisa de ffmpeg e playwright; `RATE=0.92 JITTER_EVERY_MS=0` simula rede lenta).
- Observação: ao fechar um canal `.ts`, o mpegts.js às vezes lança um `pageerror` sem mensagem ("e"). Acontece também na versão anterior (medido em 4 de 6 fechamentos) e não afeta a reprodução.

## Canais entrelaçados (adultos e 24 h): "imagem piscando"
- **Causa:** muitos desses canais são 1080i/576i (entrelaçados). O navegador mostra os dois campos juntos e, em movimento, a imagem fica com "dentes de pente" (parece piscar). Aplicativos de computador desentrelaçam sozinhos; o navegador não. Medido no Chromium com um 1080i de teste: **38% das linhas com pente** (progressivo: 0,2%).
- **Detector** (`assets/js/deint.js`, `combScore`): a cada 3 s, nos 2 primeiros minutos de um canal ao vivo, mede a % de linhas com pente. A partir de 3% em 2 amostras o canal é marcado como entrelaçado. Linha fina parada (sublinhado, placar) não conta.
- **Desentrelaçador** (Config > Desentrelaçar a imagem: Automático / Sempre / Desligado): um `<canvas>` WebGL por cima do vídeo mantém um campo e interpola o outro só onde há pente (imagem parada fica intacta). Medido na tela real: **pente de 38,3% para 2,4%** das linhas. A faixa de baixo (controles nativos) fica sem o efeito; a tela cheia nativa é trocada pelo botão **Tela cheia** da barra (a nativa só pegaria o vídeo cru).
- **Autoproteção:** se o desenho não acompanhar o vídeo (menos de 80% dos quadros em 3 s, típico de aparelho sem GPU), ele se desliga sozinho e não tenta de novo até recarregar a página. Sem GPU, no teste, ele derrubava a imagem de 588 para 188 quadros em 25 s; com a autoproteção ela volta em ~4 s.
- **Painel de detalhes** agora mostra resolução, quadros por segundo, codec, % de pente e se o desentrelaçador está ligado: com isso dá para saber, em cada canal, se o problema é entrelaçamento, rede (estoque à frente) ou peso do vídeo (quadros perdidos).
- Para testar com um arquivo `.ts` próprio: `FILE=/caminho/canal.ts tests/harness/run.sh "rótulo" 30 '{"deint":"auto"}'`.

## Servidor https:// sem CORS ("O servidor do canal bloqueia acesso de sites (CORS) ou está offline")
- **Causa:** endereços `https://` vão direto do navegador ao provedor (sem proxy). Muitos provedores liberam CORS só na API e não no stream; o canal falhava sem plano B. Reproduzido com um provedor https de teste (`HTTPS_PORT=18443` no `tests/harness/mock-provider.mjs`).
- **Correção** (`assets/js/proxy.js`, `learnProxy`): quando o acesso direto falha por rede/CORS, o servidor é lembrado em `localStorage` (`asc_px`, só `host:porta`, nunca usuário/senha) e a tentativa é refeita na hora pelo proxy do site; nas próximas vezes já vai pelo proxy. Imagens continuam diretas. "Config > Esquecer formatos lembrados" também esquece esses servidores.
- **Login sem protocolo:** se o endereço for digitado sem `http://`/`https://`, o site tenta `http://` primeiro (a maioria dos painéis IPTV é http; vai pelo proxy) e, se não conectar, `https://`.
- Se mesmo assim falhar, a mensagem agora diz "não aceitou o acesso direto (CORS) nem pelo proxy, ou está offline": aí o provedor bloqueia os servidores do Cloudflare ou está fora do ar.

## Diagnóstico de conexão e logs (versão 2026.12.09.3)
- **Configurações > Diagnóstico > "Diagnóstico de canais e filmes":** testa a conta, um canal (.m3u8 e .ts) e um filme pelo proxy e mostra, sem usuário nem senha, o status que o provedor devolveu ao Cloudflare, o tempo, o servidor final e o **rastro** dos redirecionamentos (`servidor:status>servidor:status`). Feche o player antes de rodar.
- **Cabeçalho `x-asc-trace`** (proxy): o mesmo rastro em toda resposta de vídeo. Mensagens de erro do player passam a trazer `[rastro: ...]`.
- **Filme/série com 404:** o proxy repete o pedido como VLC, sem `Range` e em conexão crua (como já fazia no 403), e o site procura o endereço do item na lista do servidor (`get.php`, igual ao DESK) também quando o erro é 404, não só 403.
- **Registro:** o proxy escreve só uma linha JSON `{"px":1,...}` por falha ou abertura de canal/filme (tipo, status, servidor:status de cada salto, tempo), sem caminho, usuário ou senha. Veja em Render > Logs.
- Testes: `node --test tests/*.mjs` (inclui `tests/trace.test.mjs`).
