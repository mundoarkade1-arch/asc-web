# ASC Player

Player web para listas IPTV (M3U/M3U8). Site estático: sem build, sem servidor, sem dependências instaladas.

## Publicar (GitHub Pages)
Settings → Pages → Deploy from a branch → `main` / `(root)`.

## Uso
Clique em **Carregar lista** e informe uma URL, um arquivo `.m3u/.m3u8` ou cole o conteúdo. Busca, categorias e favoritos ficam salvos só no seu navegador.

## Limitações
- Canais `http://` não tocam em site `https://` (bloqueio do navegador).
- Alguns provedores bloqueiam acesso direto por CORS; use arquivo ou conteúdo colado.
- hls.js e mpegts.js são carregados do jsDelivr (versões fixas) ao tocar o primeiro canal.
- O app não fornece canais; use apenas listas que você tem direito de acessar.
