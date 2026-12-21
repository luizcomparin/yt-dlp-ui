# Módulo: cdexport (exportar para CD / MP3)

> Arquivos:
> - main: `src/main/cdexport/index.ts` (leitura, fila de conversão, `.cue`), `src/main/cdexport/args.ts` (+ `args.test.ts`)
> - compartilhado: `src/shared/cdexport.ts` (+ `cdexport.test.ts`): nomes seguros, divisão em discos, CUE
> - UI: `components/CdExportDialog.tsx`, `store/cdexport.ts`, botão "CD / MP3" no cabeçalho (`App.tsx`)
>
> **Visual** ([ADR 0007](../decisoes/0007-visual-coluna-enxuta-e-modal.md)): o modal se chama "Gravar CD". À esquerda ficam passos numerados (1 Origem, 2 Tipo de CD, 3 Aparelho e som, 4 Saída, "Como gravar" recolhível), com origem e tipo em cartões destacados quando escolhidos. À direita, a lista mostra o número, o título, o nome do arquivo em mono, o estado ("pronta", "fora do CD" ou o progresso da conversão) e a duração. Quando faltam faixas da playlist, aparece um aviso no fim da lista. O rodapé mostra cada tipo com "N discos · usado de capacidade" e uma barra de ocupação.
>
> Fase: F7 · Decisões: [ADR 0004](../decisoes/0004-exportar-cd.md) · Levantamento: [propostas/cd-player.md](../propostas/cd-player.md)

## Responsabilidade
Converte **cópias** dos arquivos já baixados (ou de uma pasta qualquer) para gravar **CD de MP3** e/ou **CD de áudio**:
- divide as faixas em discos;
- numera os arquivos;
- grava tags e CD-Text;
- opcionalmente uniformiza o volume.

O módulo **não grava** o disco (D8) e **não altera** os arquivos originais.

## Fluxo
1. **Origem** (tela "CD / MP3"):
   - **Playlist carregada:** usa as faixas na ordem escolhida da tabela (preset ou personalizada, sem filtros). O arquivo de cada faixa é localizado por `library.resolveFiles`, do mesmo jeito que o M3U: primeiro o registro em `downloads`, depois um arquivo com o mesmo nome do título. Faixas sem arquivo ficam de fora, e a tela informa quantas.
   - **Pasta:** lê os arquivos de áudio (`AUDIO_EXTENSIONS`), com subpastas opcionais. A ordem é natural pelo caminho ("2 - x" antes de "10 - y"). Pastas `CD export` são ignoradas. Marcar a opção "pasta" já troca a origem e abre a seleção; se a seleção for cancelada, a origem continua "pasta" (lista vazia) e o botão **"escolher pasta de músicas…"** fica em destaque. O botão da seção Saída se chama **"escolher destino…"**, para não confundir.
   - Nos dois casos, cada arquivo passa pelo `ffprobe` (8 em paralelo) para ler duração, título, artista e se tem capa. Arquivos ilegíveis são listados à parte. Todas as faixas aparecem com a marca **✓ baixada**.
2. **Planejador** (`planExport` / `planDiscs`, puro):
   - Divide as faixas **incluídas**, na ordem, sem reordenar. Cada disco aparece como um separador na lista, com faixas, duração e tamanho estimado.
   - **"✂ novo disco aqui"** (ao passar o mouse) força o início de um disco. Os cortes valem para os dois tipos de CD.
   - Com os dois tipos ligados, o seletor "divisão: MP3 | áudio" escolhe qual plano a lista mostra.
3. **Converter e exportar** (`cd:start`):
   - A UI envia as faixas e os planos (chaves por disco).
   - O main cria `<destino>/<nome>/`. Se a pasta já existir com conteúdo, usa `<nome> (2)` e assim por diante, sem misturar nem apagar exportações anteriores.
   - Processa uma unidade de trabalho por faixa de origem: mede o volume uma vez (se ligado) e gera o MP3 e/ou o WAV. Roda até 4 em paralelo (metade dos núcleos).
   - Cada saída é gravada como `.part` e renomeada ao terminar.
   - No fim, gera um `.cue` por CD de áudio, só com as faixas convertidas com sucesso.
4. **Eventos:** `cd:event`, com `state` (início e fim) e `items` (mudanças agrupadas a cada 250 ms). O progresso de cada arquivo vem do `-progress pipe:1` do ffmpeg.

```
<destino>/<nome>/
├─ MP3/CD1/001 - Título.mp3 …       (DVD1/ se a mídia for DVD)
└─ Audio/CD1/01 - Título.wav … CD1.cue
```

O destino padrão é `<pasta de origem>/CD export`.

## Formatos (comandos exatos em `args.ts`)
| Saída | ffmpeg |
|---|---|
| MP3 | `-c:a libmp3lame -b:a 320k -ar 44100 -ac 2 -id3v2_version 3 -write_id3v1 1 -map_metadata -1` + tags `title/artist/album="<nome> CDn"/track=n/total` |
| Capa (opção "pequena") | `-map 0:v:0 -filter:v scale=500:500:force_original_aspect_ratio=decrease -c:v mjpeg -disposition:v:0 attached_pic`. Só se o arquivo tiver capa; no opus ela aparece como stream de vídeo mjpeg |
| WAV | `-c:a pcm_s16le -ar 44100 -ac 2 -map_metadata -1` |
| Volume uniforme | 1ª passagem `loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null -`; 2ª com `measured_*` e `linear=true`, seguida de `aresample=44100` |

**Opção "O aparelho mostra o nome das músicas":**
- **Desligada:** as tags de nome e o CD-Text são omitidos; fica só o número da faixa.
- **Nos dois casos:** os nomes de arquivo continuam `NNN - Título`.

## Regras de nome e limite (`shared/cdexport.ts`)
- **`safeName`:**
  - remove `\ / : * ? " < > |` e as trocas fullwidth do yt-dlp (`⧸ ： ？`…), emoji e caracteres de controle;
  - corta em 60 caracteres, sem terminar em ponto ou espaço;
  - mantém letras de qualquer alfabeto (o Joliet aceita Unicode).
- **`cdTextSafe`:** só ASCII, sem acentos; aspas duplas viram simples. Na prática, os aparelhos só mostram isso.
- **Numeração por disco:** `001…` no MP3 e `01…` no WAV, igual ao número da faixa na tag e no `.cue`.

**Limites por disco:**

| Tipo | Mídia | Limite |
|---|---|---|
| MP3 | CD 700 MB | 360.000 setores × 2048 B × 97% |
| MP3 | CD 650 MB | 333.000 setores × 2048 B × 97% |
| MP3 | DVD 4,7 GB | 4,7 GB × 97% |
| MP3 | qualquer | no máximo **255 arquivos** por disco/pasta |
| Áudio | CD 80 min | 79:30 e **99 faixas** |
| Áudio | CD 74 min | 73:30 e **99 faixas** |

- **Estimativa do MP3:** duração × 320 kbps + 60 KB (com capa) ou 4 KB (sem capa).
- **Faixa maior que um disco:** fica sozinha num disco marcado em vermelho ("não cabe").

## Interface
| Função / evento IPC | Parâmetros | Retorno / payload |
|---|---|---|
| `cd:scan-folder` | `dir`, `recursive` | `CdScanResult` (`tracks`, `unreadable`) |
| `cd:resolve-playlist` | `outputDir`, `CdPlaylistItem[]` (na ordem) | `CdScanResult` |
| `cd:start` | `CdExportRequest` (destino, nome, opções, faixas, planos) | `{ outDir }`. A conversão segue em segundo plano |
| `cd:cancel` | — | Mata os ffmpeg em andamento (árvore) e marca o resto como cancelado; os `.part` são apagados |
| `cd:state` | — | `CdExportState` (para reabrir a tela durante/depois da exportação) |
| `cd:event` (evento) | — | `{type:'state'}` / `{type:'items'}` |
| `shell:open-path` | pasta | Abre no Explorador (só pastas existentes) |

## Dependências
| Biblioteca / ferramenta | Para quê |
|---|---|
| `ffmpeg` (`deps.resolveFfmpeg`) | Conversão MP3/WAV, capa, `loudnorm` |
| `ffprobe` (mesma pasta do ffmpeg) | Duração, tags e capa de cada arquivo |
| `runner` | Processos com saída por linha e `killTree` no cancelamento |
| `library.resolveFiles` | Arquivo baixado de cada faixa da playlist |

## Erros e casos de borda
- **ffmpeg falhou:** o item fica "erro", com as últimas 20 linhas do stderr na dica, e os outros continuam. Esses erros **não** vão para o log de erros de download, porque aquele log é por vídeo do YouTube.
- **Medição de volume falhou** (ex.: faixa em silêncio, `-inf`): a faixa é convertida sem normalização.
- **Sair do app durante a exportação:** `cancelExport` no `before-quit`.
- **Opções lembradas:** ficam no `localStorage` (`cd.options`).
- **Reabrir a tela com a origem "playlist":** relê os arquivos, mas mantém as faixas desmarcadas, os cortes e o nome digitado.

## Validação (2026-12-17, ffmpeg 8.0, arquivos reais da pasta do usuário)
| Caso | Resultado |
|---|---|
| Ler a pasta `nightcores` (616 itens) | 615 faixas de áudio, todas com capa e artista; 48:59:09 no total → MP3: 11 CDs de 700 MB (~6,6 GB); áudio: 38 CDs (~29 GB) |
| Exportar 3 faixas, MP3 + áudio + volume uniforme, corte manual na 3ª | `MP3/CD1` (2), `MP3/CD2` (1), `Audio/CD1` (2) + `CD1.cue`, `Audio/CD2` (1) + `CD2.cue`. MP3 320k/44,1 kHz com capa 500×281 e tags; WAV pcm_s16le 44,1 kHz; volume medido depois: **−14,0 LUFS** |
| Nome "Teste: CD ⧸ 1" | Pasta `Teste CD 1`; CD-Text `Teste: CD 1 CD1` |
| Cancelar 1,5 s após iniciar | Nova pasta `Teste CD 1 (2)` (a anterior intacta), nenhum `.part` e nenhum ffmpeg restante |
| Tela no app (Electron, dados isolados) | Botão "CD / MP3" no cabeçalho; lista com "✓ baixada", separadores de disco e resumo por tipo |

## Notas
- **Não testado:** gravação em disco real (D8) e reprodução em CD player. A proposta recomenda gravar um CD-RW de teste antes.
- **Ainda não implementado:**
  - reordenar faixas dentro da tela (vale a ordem da origem);
  - transliteração de nomes não latinos;
  - gravar pelo app (IMAPI2).
