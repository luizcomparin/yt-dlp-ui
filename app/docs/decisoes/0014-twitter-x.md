# ADR 0014: vídeos do X (Twitter), pelo caminho dos posts

- **Status:** aceita
- **Data:** 2026-12-31

## Contexto
O pedido: baixar vídeos de links como `x.com/<usuário>/status/<id>`, inclusive NSFW. O caminho dos posts ([ADR 0010](0010-instagram.md), [ADR 0011](0011-facebook.md)) já atende sites com um vídeo por link.

Verificado com o yt-dlp 2026.12.12:
- um tweet público baixa sem login, com capa e duração;
- o `id` do yt-dlp é o da **mídia**, diferente do id do tweet, que está no link e vem no `display_id`;
- só os formatos HLS informam o codec; os mp4 prontos, não. O tamanho não vem;
- conteúdo sensível não é entregue sem login. O yt-dlp dá então a mesma mensagem de um tweet removido ou só com foto;
- um tweet com vários vídeos sai como playlist;
- num tweet sem vídeo, mas com um link, o yt-dlp segue para o outro site.

## Opções
| Opção | Prós | Contras |
|---|---|---|
| **Id do tweet (`tw:<id>`), trocando o id no yt-dlp** | O link sai do id; archive e nome do arquivo batem com o app | Um `--parse-metadata` a mais no download |
| Id da mídia | É o que o yt-dlp usa | Não permite remontar o link, e só é conhecido depois da extração |

Para o conteúdo sensível:
| Opção | Prós | Contras |
|---|---|---|
| **Cookies já configuráveis no app** | Nada a criar | O usuário precisa configurar |
| Login numa janela do app | Mais simples de usar | O app passaria a guardar uma sessão da conta |
| Outras APIs do yt-dlp (`legacy`, `syndication`) | Sem login | Testadas num tweet sensível: 404 e 403 |

## Decisão
- **Id `tw:<id do tweet>`**, com `--parse-metadata "%(display_id)s:%(id)s"` no download.
- **Formatos HLS** aceitos só para o X, para a tabela mostrar as qualidades.
- **Conteúdo sensível** pelos cookies. A mensagem de erro cita as três causas possíveis, porque não dá para distingui-las.
- **`--use-extractors twitter`** na extração: o app não segue links para outros sites.
- **Mesmos padrões dos outros posts:** sempre vídeo, título "autor - 1ª linha do texto" (sem os links `t.co`), id no nome do arquivo e um vídeo por tweet.

## Consequências
- Sem migração de banco.
- O tamanho fica vazio na tabela.
- Tweets com vários vídeos, Spaces, transmissões e links `t.co` não são aceitos. Para vários vídeos, cada um precisará de um id próprio e de `--playlist-items`.
- O download HLS deixa pedaços (`.part-Frag…`) se interrompido: a limpeza de temporários passou a apagá-los.
- Muitas consultas seguidas ao X podem levar a 403 temporário.
