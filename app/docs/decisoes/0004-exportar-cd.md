# ADR 0004: exportar para CD (F7): decisões D1–D9

- **Status:** aceita
- **Data:** 2026-12-17
- **Origem:** [propostas/cd-player.md](../propostas/cd-player.md#9-decisões-em-aberto) · Implementação: [modulos/cdexport.md](../modulos/cdexport.md)

## Contexto
A biblioteca é baixada em opus/m4a, que CD players não tocam. A proposta levantou dois tipos de CD (áudio e MP3) e deixou nove decisões em aberto.

## Decisão
| # | Decisão | Escolha | Na prática |
|---|---|---|---|
| D1 | Tipo de CD | **Os dois, com checkbox** | "CD de MP3" e "CD de áudio" podem ser gerados juntos ou separados na mesma exportação |
| D2 | Origem dos arquivos | **Exportar cópias** | Os originais nunca são alterados. As cópias vão para `<pasta>/CD export/<nome>/` |
| D3 | Taxa do MP3 | **A melhor possível** | 320 kbps CBR fixo, sem opção |
| D4 | O display mostra nomes? | **Os dois, com checkbox** | Ligado: tags ID3 (título/artista/álbum) e CD-Text no `.cue`. Desligado: só o número da faixa |
| D5 | Capa no MP3 | **As duas** | Opção "pequena (até 500 px)" ou "sem capa" |
| D6 | Volume uniforme | **Checkbox** | `loudnorm` em duas passagens (−14 LUFS), desligado por padrão |
| D7 | Pausa entre faixas (CD de áudio) | **0 s** | O `.cue` não tem `PREGAP`; só o pregap obrigatório da 1ª faixa, que o gravador põe sozinho |
| D8 | Gravação | **Ferramenta externa** | O app prepara as pastas e explica como gravar (Explorador do Windows, ImgBurn, CDBurnerXP, WMP) |
| D9 | Mídia | **As duas** | Escolha de capacidade: CD 700/650 MB e DVD 4,7 GB (MP3); CD 80/74 min (áudio). A dica sobre CD-RW fica em "Como gravar" |

Requisitos de interface definidos junto:
- Na tela principal fica **só um botão** ("CD / MP3"), que abre uma tela com tudo da conversão.
- A tela pode **ler uma pasta** qualquer de arquivos de áudio, sem depender da playlist. Os arquivos lidos aparecem como baixados.

## Consequências
- A F7 entrega também o essencial da F1 (conversão para mp3), mas só como exportação de cópias, não como formato de download.
- A F4 (volume) fica coberta só na exportação: os downloads continuam sem normalização.
- Converter opus para mp3 perde um pouco de qualidade. O MP3 a 320k CBR minimiza a perda. O CD de áudio (WAV) não perde nada além do que já foi perdido no download.
- WAV ocupa bastante disco (~10 MB/min). A tela mostra a estimativa antes de converter.
