# ADR 0013: trocar o formato atualiza a fila, e "baixada" passa a depender do formato

- **Status:** aceita (muda, da [ADR 0008](0008-video-e-formato-por-faixa.md), a chave de `downloads` e o que conta como já baixado)
- **Data:** 2026-12-30

## Contexto
O formato era fixado ao enfileirar. Quem mandava baixar tudo em 720p por engano não tinha como mudar para 1080p: a fila não tinha "remover todos", mudar o formato na tabela não afetava os itens dela, e o que já tinha baixado em 720p contava como "baixada" em qualquer qualidade (o archive do yt-dlp só guarda o id do vídeo).

## Decisão
- **Mudar o formato na tabela** (na linha ou pela seleção) atualiza o item da faixa que ainda está na fila, na mesma posição. O que está baixando recomeça. Vale também entre áudio e vídeo.
- **Mudar o padrão nas configurações não mexe na fila sozinho**: trocaria centenas de itens (e reiniciaria downloads) sem o usuário pedir. "Baixar selecionadas" aplica o padrão novo aos itens que esperam.
- **"Baixada" = baixada no formato pedido.** Em outro formato, a faixa conta como não baixada, com a nota "já tem em 720p · h264". Nada é baixado de novo sem o usuário pedir.
- **Formato desconhecido conta como baixado.** Downloads antigos nem sempre têm o formato registrado; tratá-los como "outro formato" faria baixar a biblioteca toda de novo.
- **Arquivo antigo** (decidido com o usuário): mesma extensão, o novo substitui; extensão diferente, os dois ficam.

## Opções para o arquivo antigo de mesma extensão
| Opção | Prós | Contras |
|---|---|---|
| `--force-overwrites` | Só um argumento | O yt-dlp apaga o antigo antes de baixar: uma falha deixaria sem nenhum |
| Qualidade no nome do arquivo | Nada é apagado | Muda o nome escolhido e acumula repetidos |
| **Nome provisório e troca no fim** (escolhida) | O antigo só sai quando o novo está pronto | Ocupa o espaço dos dois durante o download |

## Consequências
- `downloads` ganha formato e extensão, com a extensão na chave (migração 8). Uma versão anterior do app não consegue registrar downloads num banco já migrado.
- O arquivo novo herda o nome do antigo, inclusive a numeração.
- Para ter áudio **e** vídeo da mesma faixa, é preciso esperar o primeiro baixar antes de trocar o tipo: com ele na fila, a troca converte o item.
