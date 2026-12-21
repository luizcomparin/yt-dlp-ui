# ADR 0007: coluna lateral enxuta e configurações num modal com abas

- **Status:** aceita
- **Data:** 2026-12-21

## Contexto
Até a v0.4.1, a coluna da esquerda juntava as dependências e **todas** as configurações numa rolagem longa. Os textos de ajuda ficavam espremidos ao lado dos checkboxes, o select de numeração aparecia cortado e muitos botões secundários tinham o mesmo peso visual que "Baixar selecionadas". O visual novo partiu de um mockup feito pelo usuário com o Claude no site.

## Opções
| Opção | Prós | Contras |
|---|---|---|
| **Coluna com o uso diário + modal com abas para o resto** | Coluna curta; cada opção com espaço para título e descrição; abas agrupam por assunto | Opções raras ficam a um clique a mais |
| Manter tudo na coluna, só reorganizando | Nada muda de lugar | Continua longa; não resolve o aperto |
| Tela de configurações separada (rota) | Espaço total | Perde o contexto da lista; o app não tem roteamento |

## Decisão
- **Coluna lateral:** preset, pasta ("Salvar em"), formato padrão e proteção (botões lado a lado), numeração (interruptor + modo) e "Todas as configurações". As dependências viram uma linha de status no pé.
- **Modal Configurações:** preset no topo e abas Arquivos, Rede e proteção, Automação, Avançado, Dependências. Padrão único por opção: título, descrição embaixo, controle à direita. Salva na hora ("As alterações são salvas automaticamente").
- **Lista:** coluna "Estado" com barra de progresso; filtro de disponibilidade em abas; o formato padrão sai da barra de filtros; rodapé com o grupo "Marcar: …" e só "Baixar selecionadas" em destaque.
- **Fila:** abas de filtro (uma por vez) no lugar dos contadores que ocultavam grupos; card para o item baixando e para o com erro; concluídos em uma linha. *(As abas foram trocadas por seções colapsáveis na [ADR 0009](0009-fila-em-secoes.md).)*
- **Ícones** SVG inline (traço no estilo Lucide) em `components/ui.tsx`, sem biblioteca nova.

## Consequências
- O filtro da fila deixou de combinar grupos (ex.: "erros + na fila"); a chave `queue.hidden` do `localStorage` foi substituída por `queue.filter`.
- Sem yt-dlp/ffmpeg, o app abre o modal na aba Dependências (antes abria a coluna lateral).
- O modal CD / MP3 (agora "Gravar CD") seguiu o mesmo padrão logo depois ([cdexport](../modulos/cdexport.md)). Erros virou lista + detalhes ([errors](../modulos/errors.md)). O Console ganhou campo único com prompt e atalhos ([console](../modulos/console.md)). Com isso, todas as telas seguem o visual novo.
