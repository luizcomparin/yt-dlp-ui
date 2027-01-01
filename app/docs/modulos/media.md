# Módulo: media (o que cada faixa vai baixar)

> Arquivos: `src/shared/media.ts` (regras puras), usadas em `renderer/src/components/TrackRow.tsx`, `PlaylistView.tsx`, `store/useVisibleTracks.ts`, `store/playlist.ts` e `main/queue/manager.ts`
> Requisitos: R1 + vídeo ([ADR 0008](../decisoes/0008-video-e-formato-por-faixa.md))

## Responsabilidade
Decidir, para cada faixa, **o que baixar**: áudio ou vídeo, a expressão `-f` do yt-dlp, o contêiner, o rótulo e o tamanho mostrados na tabela e se a qualidade pedida falta no vídeo. Não monta o comando (isso é do [args.ts](ytdlp-args.md)) nem lê formatos do yt-dlp (isso é do `info.ts`).

## Fluxo
1. **Padrões** (`MediaDefaults`, das configurações): `mediaType` (áudio/vídeo), `audioFormat`, `videoQuality` (teto) e `videoContainer` (mp4/mkv).
2. **Escolha da faixa** (`formatOverride[rowId]` no store), por prioridade:
   - `format_id` exato (select da linha), de áudio ou de vídeo;
   - regra aplicada à seleção: `rule:audio:<best|opus|m4a>` ou `rule:video:<best|2160|…|360>` ("Formato…" na barra de seleção);
   - sem escolha: o padrão (no Instagram, no Facebook e no X, sempre vídeo: `defaultMediaFor`).
3. **`planDownload(track, defaults, choice)`** devolve o `DownloadPlan`:

| Caso | `-f` | Rótulo |
|---|---|---|
| Áudio (regra/padrão) | `formatSelector(pref)` (como antes) | do `pickFormat` (só faixas originais, sem DRC) |
| Áudio exato | o `format_id` | `opus 137k` |
| Vídeo com formatos conhecidos | `<id>+ba[ext=m4a]/<id>+ba/<genérico>` (mp4) | `1080p60 · h264` |
| Vídeo sem formatos (cache antigo ou sem faixa) | genérico: `bv*[height<=N]+ba[ext=m4a]/bv*[height<=N]+ba/b[height<=N]/bv*+ba[ext=m4a]/bv*+ba/b` | `até 1080p` |

Em vídeo vertical, o genérico de reserva limita por `width` em vez de `height` (a qualidade é o lado menor). Sem áudio conhecido, `<id>` sozinho entra antes do genérico.

4. A UI manda o plano pronto para a fila (`EnqueueItem.download = { media, format, container, formatId, label }`, por `toEnqueue`). Sem ele (ex.: `replaceJob`), a fila usa `planDownload(null, settings)`.

## Escolha do vídeo (`pickVideo`)
- Maior **qualidade** ≤ teto (qualidade = `p` do `format_note`, ou o lado menor do quadro). Sem nenhuma ≤ teto, a menor disponível.
- Empate: maior fps → SDR antes de HDR → codec pelo contêiner (mp4: H.264 > VP9 > AV1; mkv: AV1 > VP9 > H.264) → maior bitrate.
- **Tamanho** = vídeo + áudio que o acompanha (melhor original; AAC no mp4).
- **`missingQuality`**: o teto pedido (≠ melhor) é maior que a qualidade escolhida. A tabela mostra a coluna Formato em âmbar com `↓ 720p · h264` e a dica "1080p não existe neste vídeo".
- **`needsVideoInfo`**: faixa enriquecida antes de o app guardar vídeo. Fica em âmbar até os detalhes chegarem.

## Marcas por tipo
- `mediaKey(kind, id)`: áudio = `id` (compatível com o que já existia); vídeo = `video:<id>`. Usada em `archived`, `elsewhere`, `fileKeys` e `byVideo` da fila.
- `choiceKind(track, defaults, choice)`: só o tipo, barato, para as marcas ("baixada", "já existe na pasta"), a contagem do botão "Baixar selecionadas" e o "só não baixadas".

## Já baixado neste formato?
`hasFormat(pedido, baixados)` compara o plano com os formatos registrados em `downloads`: mesmo contêiner e mesmo `format_id` ou, no vídeo, mesmo rótulo (o `format_id` do Instagram e do Facebook muda a cada consulta). Com qualquer lado desconhecido, responde que sim. Usado pela tabela (`folderState` em `store/playlist.ts`) e pela fila. Ver [ADR 0013](../decisoes/0013-trocar-formato-na-fila.md).

## Interface
| Função | Uso |
|---|---|
| `planDownload`, `choiceKind` | Plano e tipo de uma faixa |
| `pickVideo`, `sortVideoFormats`, `videoQualityLabel`, `videoCodecName` | Vídeo: escolha, ordem do select e rótulos |
| `genericVideoSelector` | `-f` sem formatos conhecidos |
| `parseRule`, `ruleChoice`, `ruleLabel`, `defaultRule` | Regras aplicadas à seleção |
| `mediaKey` | Chave das marcas por tipo |

## Erros e casos de borda
- `format_id` escolhido que não existe no vídeo (ex.: escolha de outro vídeo) → cai no padrão.
- O `format_id` pode sumir entre o enriquecimento e o download: o seletor genérico de reserva cobre.
- Vídeo sem formatos de vídeo (ex.: restrito) → seletor genérico; o yt-dlp decide.

## Testes
`media.test.ts`: escolha do vídeo (teto, codec por contêiner, fps/HDR, nada abaixo do teto), plano (áudio igual ao anterior, vídeo exato + reserva, tamanho somado, qualidade faltando, cache antigo, prioridade das escolhas), regras e rótulos. Formatos de um vídeo real (RsQTY9VLGPs).
