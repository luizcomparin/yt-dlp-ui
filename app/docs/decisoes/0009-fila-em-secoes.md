# ADR 0009: fila separada em seções colapsáveis por status

- **Status:** aceita (substitui a parte "Fila: abas de filtro" da [ADR 0007](0007-visual-coluna-enxuta-e-modal.md))
- **Data:** 2026-12-21

## Contexto
Desde a ADR 0007, o painel da fila tinha abas de filtro (Tudo · Baixando · Na fila · Concluídos · Erros) e uma lista só. Na aba "Tudo", o item baixando, os pendentes, os erros e centenas de concluídos ficavam misturados, e as ordenações "Erros primeiro" / "Pendentes primeiro" existiam para compensar isso. O pedido: uma lista para cada status, expansível e colapsável, com as vazias fechadas por padrão.

## Opções
| Opção | Prós | Contras |
|---|---|---|
| **Uma lista virtualizada com cabeçalhos de seção** | Continua leve com 600+ itens; um único scroll | `position: sticky` não funciona nos cabeçalhos (saem do DOM ao rolar); o fixo no topo é uma cópia sobreposta (v0.7.1) |
| Um virtualizador por seção | Cada seção independente | Vários scrolls ou alturas fixas por seção; complexo |
| Seções sem virtualização | Simples | 600+ linhas renderizadas de uma vez |
| Manter abas e só agrupar a aba "Tudo" | Mudança menor | Duas formas de filtrar a mesma coisa |

## Decisão
- **Seções na ordem:** Baixando, Na fila, (Pausados, só quando há algum), **Erros**, Concluídos. Erros vem antes dos concluídos para não ficar escondido depois de centenas de itens.
- **Abrir/fechar:** clique no cabeçalho. Sem escolha do usuário, a seção fica **aberta se tem itens e fechada se está vazia**. A escolha fica lembrada (`localStorage`: `queue.sections`). Quando uma seção **esvazia**, a escolha dela é esquecida e ela volta ao padrão (fechada); quando voltar a ter itens, abre sozinha.
- **Ações no cabeçalho da seção:** "Tentar todas" em Erros e "Limpar" em Concluídos (antes ficavam na barra de cima).
- **Ordenação** vale dentro de cada seção: Ordem da fila, Término mais recente, Término mais antigo. "Erros primeiro" e "Pendentes primeiro" saíram (as seções já fazem isso); um valor antigo lembrado volta para "Ordem da fila".
- As abas de filtro saíram.

## Consequências
- A chave `queue.filter` do `localStorage` deixou de ser usada (fica órfã, sem efeito).
- A lógica fica em funções puras (`buildItems`, `resetEmptied` em `lib/queueView.ts`), testadas.
