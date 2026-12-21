# ADR 0008: baixar vídeo, com qualidade como teto e regra aplicada à seleção

- **Status:** aceita
- **Data:** 2026-12-21

## Contexto
Até a v0.5.1, o app baixava só áudio (`-x --audio-format best`). O enriquecimento já recebia todos os formatos do vídeo, mas `info.ts` descartava os de vídeo. O pedido: baixar também o vídeo, com todos os formatos e qualidades que o link oferece, escolhendo por faixa, e um seletor geral que defina a mesma qualidade para várias faixas, cuidando das faixas que não têm aquela qualidade.

O app supunha um download por vídeo em cada pasta: um archive por pasta, a fila recusando o mesmo vídeo duas vezes, `downloads` com chave (vídeo, pasta) e a marca "baixada" pelo id. Com áudio e vídeo, o vídeo de uma música já baixada como áudio seria pulado como "já baixado".

## Opções

**Qualidade pedida que o vídeo não tem**
| Opção | Prós | Contras |
|---|---|---|
| **Teto (`<=`): a melhor até a qualidade** | Nunca falha; cada vídeo baixa o melhor que tem até o limite | O arquivo pode sair abaixo do pedido (mostrado antes, em âmbar) |
| Altura exata | Previsível | "Requested format is not available" no meio da fila |
| Pular a faixa | Nada abaixo do pedido | Faixas somem do download sem o usuário escolher |

**Aplicar a vários de uma vez**
| Opção | Prós | Contras |
|---|---|---|
| **Regra ("vídeo até 720p", "áudio opus")** | Vale para qualquer vídeo, com o mesmo teto do padrão | Uma forma a mais de escolha (além de exata e padrão) |
| format_id exato | Simples | Cada vídeo tem formatos diferentes: o id de um não existe nos outros |

**Um ou vários formatos por faixa no mesmo lote**: decidido com o usuário: **um** formato por faixa. Áudio e vídeo do mesmo vídeo continuam possíveis, em downloads separados.

## Decisão
- **Tipo padrão nas configurações:** Áudio (como antes) ou Vídeo, com **qualidade máxima** (teto) e contêiner **MP4** (padrão, compatível) ou MKV.
- **Prioridade de escolha por faixa:** formato exato do select da linha > regra aplicada à seleção ("Formato…" na barra de seleção) > padrão. Uma escolha é uma string: o `format_id` ou `rule:audio:<pref>` / `rule:video:<qualidade>`.
- **A UI resolve o formato exato antes de baixar** (`planDownload`, em `shared/media.ts`): com os formatos do vídeo conhecidos, o `-f` é o `format_id` escolhido pela mesma regra que a tabela mostra, com o seletor genérico (`bv*[height<=N]+ba…`) de reserva. Assim a prévia (rótulo, tamanho, aviso) é o que será baixado, e o lado menor do quadro (qualidade nominal do YouTube) vale também para vídeos verticais, que o `height<=` do yt-dlp trataria errado.
- **Ordem de preferência na mesma qualidade:** maior fps, SDR antes de HDR, e o codec pelo contêiner: no MP4, H.264 > VP9 > AV1 (compatibilidade); no MKV, AV1 > VP9 > H.264 (tamanho).
- **Áudio do vídeo:** sempre o melhor áudio **original** (AAC no MP4), juntado pelo ffmpeg. Formatos com áudio embutido (o 18) ficam de fora: em vídeos dublados, o áudio deles é de uma dublagem qualquer (visto num vídeo real: árabe). Formatos HLS (m3u8) também, porque duplicam as mesmas resoluções.
- **Áudio e vídeo convivem na mesma pasta:** archive separado para vídeo (`.yt-dlp-archive-video.txt`); a fila considera duplicata o mesmo vídeo **no mesmo tipo**; `downloads` ganha o tipo na chave; as marcas da tabela usam `mediaKey` (`video:<id>`) e olham o tipo que cada linha vai baixar.

## Consequências
- O cache antigo não tem os formatos de vídeo (`Track.videoFormats = null`). Com o tipo Vídeo, o carregamento enriquece de novo só essas faixas, e ao trocar para Vídeo o app busca isso sozinho (links da lista com faixas sem os dados).
- Downloads antigos de áudio continuam valendo: o archive de áudio, os registros e a chave de arquivo do áudio não mudaram (`.webm` continua sendo áudio).
- O M3U usa os arquivos do tipo padrão, com o outro tipo como reserva. A exportação para CD continua só com áudio.
- Acima de 1080p o YouTube costuma não ter H.264: o MP4 sai com VP9/AV1 dentro, que o Windows 11 toca; quem precisa de outro codec escolhe o formato exato na linha.
