# ADR 0006: carregar um link soma as faixas à lista

- **Status:** aceita
- **Data:** 2026-12-21

## Contexto
Até a v0.4.0, carregar um link trocava a lista inteira: a tabela mostrava uma playlist (ou um vídeo) por vez. Para juntar faixas de várias playlists ou vídeos soltos num mesmo download (mesma ordem, mesma numeração, mesmo M3U), era preciso baixar cada um separado.

## Opções
| Opção | Prós | Contras |
|---|---|---|
| **Lista com várias fontes no renderer** (o main continua carregando um link por vez) | Nada muda no main, no banco nem no IPC. Cache, listagem e enriquecimento seguem por playlist | O store precisa saber de qual link veio cada faixa |
| Vários carregamentos em paralelo no main | Links aparecem juntos | Mais requisições simultâneas ao YouTube (contra o anti-bloqueio, R13) |
| Abas, uma por playlist | Nenhuma mistura | Não resolve o pedido (uma lista só para baixar) |

## Decisão
- **Carregar um link novo acrescenta as faixas dele ao fim da lista.** Carregar um link que já está nela atualiza só as faixas dele, no mesmo lugar.
- **Cada faixa lembra o link de origem** (`rowSource`). A fila e "substituir" usam a playlist de origem (`playlistIdOf`).
- **O mesmo vídeo em dois links aparece uma vez só**, na posição do primeiro link que o trouxe.
- **Um carregamento por vez.** Um link novo durante a *listagem* espera a vez. Durante o *enriquecimento* (que pode levar minutos), o enriquecimento é interrompido, o link novo é carregado e depois o anterior é retomado (só o que falta, pelo cache).
- **"limpar lista"** esvazia a lista; o **×** de cada link tira só as faixas dele.

## Consequências
- `Track.index` no renderer passa a ser a posição na lista toda (não mais a da playlist do YouTube).
- A sessão guarda a lista de links (`ui.session.urls`), e o formato antigo (`url`) continua sendo lido.
- Títulos que precisam de um nome só (M3U, CD, CSV) usam "Primeira playlist + N outras".
