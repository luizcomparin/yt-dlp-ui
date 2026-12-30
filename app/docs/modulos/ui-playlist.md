# Módulo: UI da playlist (tabela, seleção, ordenação, filtros, formato)

> Arquivos:
> - lógica pura: `src/shared/tracks.ts` (+ `tracks.test.ts`), `src/renderer/src/lib/sources.ts` (+ `sources.test.ts`)
> - estado: `src/renderer/src/store/playlist.ts`, `store/useVisibleTracks.ts`, `store/settings.ts`
> - componentes: `components/PlaylistView.tsx`, `TrackTable.tsx`, `TrackRow.tsx`, `App.tsx` (layout)
>
> Fase: 3 · Requisitos: R1 (formato), R4 (ordenação), R5 (lista), R6 (filtro)

## Responsabilidade
Mostrar as faixas carregadas pelo módulo [playlist](playlist.md) e permitir escolher **o que** baixar (seleção), **em que ordem** (ordenação) e **em que formato**. O download em si é feito pela [fila](queue.md). **"Baixar selecionadas (N)"** enfileira as selecionadas **na ordem visível**. O ↓ de cada linha enfileira só aquela faixa.

## Fluxo de dados
```
store/playlist (tracks, order, selected, formatOverride, sortId, filterText, showUnavailable)
store/settings (audioFormat)
        │
        ▼
useVisibleTracks()  = sortTracks(filterTracks(tracks))        ← src/shared/tracks.ts (puro)
useSelectionSummary() = soma de duração/tamanho via pickFormat
        │
        ▼
PlaylistView ─▶ TrackTable (virtualizada) ─▶ TrackRow (seletores por faixa)
```
- **A ordem visível é a ordem de download.** A fila da fase 4 vai consumir `useVisibleTracks()` filtrado pelas selecionadas.
- **`TrackRow`** assina só os dados da própria faixa (`s.tracks[id]`, `s.selected[id]`…). Atualizações do enriquecimento, que chegam a cada 250 ms, re-renderizam só as linhas afetadas.

## Lista com vários links
Carregar um link **soma** as faixas dele à lista, em vez de trocar ([ADR 0006](../decisoes/0006-lista-com-varios-links.md)).

| Situação | Comportamento |
|---|---|
| Link novo | Faixas entram no fim da lista. A busca é limpa (para não esconder as faixas novas) |
| Link que já está na lista | Atualiza só as faixas dele, no mesmo lugar (seleção e formatos mantidos) |
| Outro link do mesmo conteúdo (ex.: `watch?v=…&list=X` e `playlist?list=X`) | Vira atualização da fonte que já está na lista |
| Carregando | Spinner no cabeçalho (listagem e busca de detalhes). Enquanto o link é **listado**, linhas de skeleton com brilho (shimmer) no fim da tabela: 6 com a lista vazia, 1 com faixas já na lista. Os dois só aparecem após ~300 ms (`useDelayed`), para não piscar ao restaurar do cache; com "reduzir movimento" do sistema, ficam parados |
| Erros e avisos | Texto curto visível; o texto bruto do yt-dlp fica em "detalhes técnicos (N)", recolhido (também com a lista vazia) |
| Link que falhou | Fica listado no painel de falhas (`LoadIssues`), com o motivo, até "Tentar de novo" ou "Dispensar". Vários links que falham aparecem todos |
| Site bloqueou (429) | O app para de consultar **esse site** no primeiro bloqueio: o link e os próximos dele ficam "em espera" no mesmo painel, e os de outros sites seguem. "Tentar de novo", "atualizar tudo" ou um Carregar à mão liberam uma nova tentativa; link copiado automaticamente, não |
| Mesmo vídeo em dois links | Aparece uma vez, na posição do 1º link. Se todas as faixas de um link já estavam na lista, nada entra e aparece um aviso |
| Link novo enquanto outro está **listando** | Espera a vez ("N links aguardando") |
| Link novo enquanto outro está **buscando detalhes** | Interrompe o enriquecimento, carrega o novo e depois retoma o anterior (só o que falta). Links que chegam durante a interrupção entram na espera, antes da retomada |
| "parar" | Para o carregamento atual e descarta os que aguardavam (inclusive por bloqueio) |
| "atualizar tudo" | Recarrega todos os links ignorando o cache, um por vez |
| "limpar lista" | Esvazia a lista (arquivos baixados e fila não mudam) |
| 🔗 de uma faixa | Copia o link do vídeo (o efetivo, se substituída); o ícone vira ✓ por 1,5 s. Por passar por `copyText` (`lib/clipboard.ts`), não dispara o aviso "carregar link copiado" ([extras](extras.md)), que ignora o que o próprio app copiou. A tela de erros usa o mesmo helper |
| 🗑 de uma faixa | Exclui a faixa da lista. Ver [Excluir faixas](#excluir-faixas) |
| ~~× de um link~~ | Removido da UI junto com os chips dos links (pedido do usuário, v0.5.0). A ação `removeSource` continua no store |

- **Estado** (`store/playlist.ts`): `sources` (links na ordem), `rowSource` (rowId → link de origem), `loadingUrl`, `pending` (espera), `failed` (não carregaram) e `blocked` (sites bloqueados). Só `pump` inicia carregamentos, um por vez; testes em `playlist.test.ts`. `playlist` é um **resumo** para títulos: a própria playlist, ou "A + N outras" (`summarize`).
- **`Track.index` no renderer = posição na lista toda.** A listagem final de um link (`listed`) remonta a ordem fonte por fonte (`rebuildOrder`) e reindexa (`reindex`). Por isso "Ordem da playlist" é a ordem dos links e, dentro de cada um, a da playlist.
- **Playlist de origem:** a fila (`playlistId` do job), "substituir" e o "#" na fila usam `playlistIdOf(state, rowId)`.
- **Eventos atrasados** de um carregamento parado/encerrado são ignorados (conjunto `dead` de loadIds).

## Excluir faixas
- **🗑 na linha** (aparece ao passar o mouse, ao lado do ↓): tira a faixa da lista. O arquivo baixado e a fila **não mudam**.
- **"Excluir" na barra de seleção:** exclui todas as selecionadas (as mesmas da contagem "N selecionadas", inclusive as escondidas por filtros ou busca). A partir de 10 faixas pede confirmação, que avisa quantas estão escondidas; depois mostra um aviso lembrando o "restaurar".
- **Lembrada por link:** `removed` no store (rowId → link de origem), salvo em `ui.sel:<url>` (`removed`). Recarregar o link ("atualizar tudo", reabrir o app, carregar de novo) **não traz a faixa de volta**: o evento `tracks` ignora as excluídas.
- **"N excluídas · restaurar"** no cabeçalho: esvazia `removed` e recarrega os links delas **só do cache** (sem consultar o YouTube); elas voltam na posição da playlist. Na ordem "Personalizada", voltam para o fim (como faixas novas).
- **Excluir todas as faixas de um link** faz o link sair da lista no próximo carregamento (link sem faixas é retirado).
- A remoção das linhas (`dropRows` em `lib/sources.ts`) é a mesma do "tirar link": ordem, seleção, formatos, ordem manual e reindexação.

## Ordenação (R4) — `SORT_PRESETS`
| Opção | Chave |
|---|---|
| Ordem da playlist | `playlist` ↑ |
| Ordem inversa | `playlist` ↓ |
| Mais recentes | `date` ↓ |
| Mais antigas | `date` ↑ |
| Título (A–Z) | `title` ↑ (`Intl.Collator` pt-BR, sem diferenciar caixa e acentos) |
| Mais curtas | `duration` ↑ |
| Mais longas | `duration` ↓ |

- **Valores ausentes vão sempre para o fim**, em qualquer direção. Ex.: faixa sem data porque o enriquecimento ainda não chegou. A UI avisa "N faixas ainda sem data".
- **Empates** mantêm a ordem da playlist.

## Coluna # e ordem personalizada
- **A coluna # mostra a posição na ordem escolhida** (1, 2, 3… sobre todas as faixas, sem considerar filtros e busca). O número original da playlist do YouTube aparece no tooltip quando é diferente.
- **Mover uma faixa:** clicar no número abre um campo; digitar a nova posição e Enter (ou sair do campo) move a faixa; Esc cancela. As demais se deslocam: mover da 60 para a 2 faz a que estava na 2 ir para a 3, e assim por diante. Posições fora da faixa vão para a primeira/última.
- **"Personalizada":** ao mover, "Ordenar" passa para a opção **Personalizada** (`CUSTOM_SORT_ID`), que só aparece no seletor depois que existe uma ordem manual. O ponto de partida é a ordem exibida no momento (ex.: mover a partir de "Mais antigas" parte dessa ordem).
- **Trocar para outro preset** mantém a ordem manual guardada; voltar para "Personalizada" a restaura. Mover de novo a partir de um preset substitui a ordem manual.
- **Faixas novas** (que entram na playlist depois) vão para o fim da ordem manual, na ordem da playlist; faixas que saíram são ignoradas.
- **Lógica pura** em `src/shared/tracks.ts`: `moveToPosition`, `applyCustomOrder`, `orderTracks` (preset ou personalizada). `useOrderedTracks()` dá a lista ordenada sem filtros (base das posições) e `useVisibleTracks(ordered)` aplica os filtros, preservando a ordem.
- A ordem personalizada é também a ordem de download e do M3U.

## Prévia da numeração
Com **"Numerar arquivos na ordem escolhida"** ligado (configurações), o título mostra o prefixo que o arquivo vai receber (`01 - Título`). O `PlaylistView` calcula o número de cada linha (`numbering`) e envia **o mesmo número** no download (`number`/`numberTotal` do item), então a prévia e o arquivo coincidem. Depende do modo (`settings.numberMode`, ver [queue](queue.md#numeração-opcional)):

| Modo | Quais linhas mostram número | Número |
|---|---|---|
| **Por download** (`batch`, padrão) | Só as que viram arquivo novo no próximo "Baixar selecionadas": selecionadas, visíveis, disponíveis, ainda não baixadas e fora da fila (as com erro e as já baixadas em outro formato mantêm o nome antigo) | 1…N dentro desse lote, na ordem visível; largura pelo N |
| **Pela posição** (`position`) | Todas | Posição da coluna #; largura pelo total da playlist |

- **Por download, o número muda** com a seleção, os filtros, a busca e o andamento da fila: é uma prévia do próximo lote, não um número fixo da faixa.
- **↓ de uma linha:** por download gera `01`; pela posição, o número da coluna #.

## Filtros (R6)
- **Abas de disponibilidade** (`AvailabilityFilter` em `src/shared/tracks.ts`; na UI, "Disponíveis", "Todas", "Precisam trocar", "Substituídas", "Erros"). Cada aba mostra a contagem.

  | Opção | Mostra |
  |---|---|
  | Todas | Tudo |
  | Só disponíveis | Oculta privadas, removidas e indisponíveis. As `restricted` continuam, porque podem funcionar com cookies |
  | Precisam substituir | `needsReplacement`: indisponíveis, ou restritas sem formatos, **ainda não substituídas**. As mesmas que mostram o botão "⇄ substituir" ([replace](replace.md)) |
  | Substituídas | Faixas com `replacedFrom`, para revisar as trocas |
  | Erros de download | Faixas cujo job mais recente (do vídeo efetivo) está em `error` na pasta atual. Vem da fila (`useErrorVideoIds`) |

  Com "Precisam substituir" ativo, uma faixa some da lista assim que é substituída, e a contagem cai.
- **Busca:** por título ou canal, sem acento e sem diferenciar maiúsculas.

## Seleção
| Situação | Comportamento |
|---|---|
| Faixas novas | Entram **marcadas**, exceto as indisponíveis e as **já baixadas** (archive da pasta, R9) |
| "só não baixadas" | Seleciona as visíveis que não estão na pasta, ou que estão em outro formato |
| Faixa que se revela indisponível no enriquecimento | É desmarcada |
| Shift + clique | Aplica o mesmo valor ao intervalo, **na ordem visível** |
| Tamanho do checkbox | 18 px (maior que o nativo, `CHECKBOX` em `TrackRow.tsx`), na linha e no cabeçalho. A coluna tem só a largura do checkbox (`COLS.check`) |
| Checkbox do cabeçalho, "Marcar: visíveis / nenhuma", "inverter" | Atuam só sobre as faixas visíveis (respeitam filtros e busca) |
| Recarregar um link que já está na lista | Preserva a seleção e os formatos escolhidos |

A barra inferior mostra a contagem, a duração e o tamanho total das selecionadas.

**"Baixar selecionadas (N)"**: N conta só as selecionadas que **ainda não** estão na fila (pendentes/concluídas) nem baixadas no formato pedido. Contam também as com erro (re-tentadas na mesma posição), as que esperam na fila em outro formato (atualizadas no lugar) e as já baixadas em outro formato. Com N = 0, o botão fica desabilitado. O tamanho aparece com `~` se algum valor for estimado.

## Formato (R1 + vídeo)
**Tipo padrão** (`settings.mediaType`): **Áudio** (padrão) ou **Vídeo**. Fica na coluna lateral e nas Configurações (`MediaPicker`). As regras de escolha estão em [media](media.md) e na [ADR 0008](../decisoes/0008-video-e-formato-por-faixa.md).

**Áudio** (`settings.audioFormat`), sempre **sem recodificar**:

| Preferência | Seletor `-f` |
|---|---|
| Melhor disponível | `bestaudio` |
| Opus | `bestaudio[acodec=opus]/bestaudio` |
| AAC (m4a) | `bestaudio[ext=m4a]/bestaudio` |

**Vídeo:** qualidade máxima (`videoQuality`: Melhor, 2160p…360p) e contêiner (`videoContainer`: **MP4**, padrão, ou MKV). A qualidade é um **teto**: vídeo sem ela baixa a melhor abaixo. Ao trocar para Vídeo, o app busca os detalhes de vídeo das faixas do cache antigo (`fetchVideoInfo`) e mostra quantas ainda faltam, com "buscar".

- **Por faixa:** o select da coluna Formato tem os grupos **Vídeo** (por qualidade, depois codec), **Áudio original** e **Áudio dublado: <idioma>**. O 1º item é o padrão (ou a regra aplicada) e mostra o que vai ser baixado. A escolha (`formatOverride`) prevalece sobre o padrão.
- **Para várias faixas:** o select **"Formato…"** da barra de seleção aplica uma regra (áudio melhor/opus/AAC, vídeo até Np) a todas as selecionadas, ou as volta ao padrão. É uma regra, e não um formato exato, porque cada vídeo tem formatos diferentes. O aviso diz quantas não têm a qualidade.
- **Qualidade que falta:** a coluna Formato fica em **âmbar** com `↓ 720p · h264` e a dica "1080p não existe neste vídeo". Faixas sem detalhes de vídeo também ficam em âmbar (`até 1080p`).
- **Coerência:** `planDownload()` ([media](media.md)) calcula o plano de cada faixa. As colunas Formato e Tamanho, o total da seleção e o download usam o mesmo plano. No vídeo, o tamanho é vídeo + áudio. Versões **DRC** (`251-drc`) são ignoradas na escolha automática.
- **Marcas por tipo:** "baixada", "já existe na pasta", "baixada em outra pasta", "só não baixadas" e a contagem de "Baixar selecionadas" olham o tipo que cada linha vai baixar (o áudio baixado não conta para o vídeo). A marca do vídeo é "vídeo baixado".
- **Dublagem automática:** vídeos dublados pelo YouTube trazem uma faixa de áudio por idioma (ids `251-0`…`251-20`, `139-0`…). Cada formato tem o campo `original`, preenchido por `markOriginal()` (`shared/tracks.ts`):
  - com a marca `original` no `format_note` (o yt-dlp a põe quando há várias faixas), só essas faixas são originais (dublagens e audiodescrição ficam de fora);
  - sem a marca, vale o idioma do `bestaudio`; sem idioma, tudo é original (vídeo comum).

  A escolha automática do `pickFormat()` considera só as faixas originais, mesmo que uma dublagem tenha bitrate maior. No select, as originais vêm primeiro e as dublagens ficam em grupos "Dublado: <idioma>", em ordem alfabética. Escolher uma dublagem manualmente funciona normalmente. O download pela preferência global já pega o original, porque a ordenação padrão do yt-dlp prioriza o idioma original.

## Reabrir de onde parou (sessão)
`store/session.ts` guarda o estado da interface no `localStorage` da janela. É só estado de UI; os dados (cache, substituições, fila) já ficam no SQLite.

| Chave | Conteúdo | Restaurado quando |
|---|---|---|
| `ui.session` | Links da lista (`urls`, na ordem; o formato antigo `url` ainda é lido), ordenação, filtro "Exibir", busca | Na abertura do app: os links são recarregados sozinhos, um por vez, **só do cache** (sem consultar o YouTube). Para buscar faixas novas, Carregar o link de novo ou "atualizar tudo". Link sem cache é carregado pela rede |
| `ui.sel:<url>` | Seleção (marcadas/desmarcadas explicitamente), formatos escolhidos e faixas excluídas daquele link | Ao adicionar aquele link à lista. Faixas novas seguem a regra padrão |
| `ui.scroll:<url>` | Posição de rolagem da tabela (chave = 1º link da lista) | Uma vez, quando as faixas aparecem |
| `ui.order:<urls>` | Ordem "Personalizada" (rowIds) da lista; chave = links separados por `\n` (com um link só, a própria url) | Na abertura do app, ou ao carregar um link com a lista vazia. Sem ordem salva, "Personalizada" volta para "Ordem da playlist" |

- **Gravação:** com debounce de 500 ms (sessão/seleção) e 300 ms (rolagem). A seleção só é gravada depois que a playlist tem faixas, para não gravar vazio durante o carregamento.
- **Link novo:** adicionar um link à mão limpa a busca. Na abertura do app, a busca restaurada é mantida.
- **Validado (cópia dos dados do usuário):** ordenação "Mais antigas", "Só disponíveis", 3 faixas desmarcadas e rolagem até a faixa 177 → fechar → reabrir sem cliques: tudo restaurado (609 selecionadas, mesma rolagem).

## Identidade das linhas
As linhas são chaveadas por `rowId` (o vídeo original da playlist): ordem, seleção e formato manual. O vídeo a baixar é `videoId`, que difere de `rowId` quando a faixa foi [substituída](replace.md).

## Layout
Visual definido na [ADR 0007](../decisoes/0007-visual-coluna-enxuta-e-modal.md). Peças comuns (ícones SVG, interruptor, botões lado a lado, classes de campo/botão) ficam em `components/ui.tsx`.

- **Cabeçalho:** botão da coluna lateral, logo, campo do link, **Carregar**, Console, CD / MP3, Erros (com a contagem de falhas em vermelho), engrenagem (abre o modal de [configurações](settings.md)) e **Fila** (mostra "N ativos").
- **Três colunas:** coluna lateral (atalhos das configurações, ver [settings](settings.md)), lista no meio e [fila](queue.md) à direita. As duas laterais são retráteis, com estado lembrado no `localStorage` (`usePersistentState`: `ui.showSettings`, `ui.showQueue`).
- **Dependências:** uma linha de status no pé da coluna lateral ("yt-dlp · ffmpeg · deno prontos" ou "faltando: …"), com o link "gerenciar"/"instalar", que abre o modal na aba Dependências. Se faltar yt-dlp ou ffmpeg, o modal abre sozinho nessa aba (uma vez por abertura do app).
- **Cabeçalho da lista:** título, resumo colorido (faixas · baixadas em verde · indisponíveis em âmbar · "listando…" em azul com spinner), "Atualizar tudo"/"Parar" e "Limpar lista". Os chips de cada link (com o × para tirar um link) foram removidos: com vários links, o título mostra "N links na lista".
- **Barra de filtros:** busca, "Ordenar" e o filtro de disponibilidade como **abas** (Disponíveis, Todas, Precisam trocar; Substituídas e Erros só aparecem quando têm faixas). O formato padrão saiu daqui e foi para a coluna lateral e o modal.
- **Coluna "Estado"** na tabela: a marca de download (na fila, baixando N% com barra de progresso, pausado, erro, baixada, já tem em outro formato, já existe na pasta, baixada em outra pasta) e a de disponibilidade (privado, removido, indisponível, restrito). A marca "⇄ substituída" continua na 2ª linha, junto do canal.
- **Coluna "Publicado"** se esconde quando a área da tabela fica estreita (container query `@4xl`).
- **↓ de cada linha** aparece ao passar o mouse.
- **Rodapé da lista:** contagem e totais da seleção; grupo "Marcar: visíveis / nenhuma / só não baixadas / inverter"; M3U; e só **Baixar selecionadas** com destaque. Avisos (faixas adicionadas, M3U salvo) aparecem numa faixa verde acima do rodapé.
- **Tabela virtualizada** com `@tanstack/react-virtual`, com linhas de altura fixa (54 px). Nas 637 faixas, só ~20 linhas existem no DOM.

## Dependências
`@tanstack/react-virtual`, `zustand`.

## Validação (2026-11-10, playlist do usuário com 637 faixas)
- **Ordenação:** mais recentes (10/11/2026 primeiro), mais antigas (07/01/2007 primeiro), inversa (637, 636…).
- **Filtros:** ocultar indisponíveis → 633 visíveis. Busca "bad girl" → 2 faixas.
- **Seleção:** inverter, shift-intervalo (desmarcou exatamente as linhas 2 a 6) e checkbox do cabeçalho.
- **Formato:**
  - trocar para m4a altera os tamanhos;
  - download com preferência m4a gerou `.m4a` (AAC);
  - a escolha manual `251` gerou `.opus`, mesmo com preferência m4a;
  - os dois saíram com capa 360×360.
