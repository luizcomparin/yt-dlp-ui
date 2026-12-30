# ADR 0011: vídeos e reels do Facebook, pelo caminho dos posts

- **Status:** aceita; a recusa de `fb.watch` e `/share/` foi substituída pela [ADR 0012](0012-facebook-compartilhamento.md)
- **Data:** 2026-12-29

## Contexto
O pedido: baixar vídeos de links como `facebook.com/reel/<id>` e `facebook.com/watch?v=<id>`. O yt-dlp já faz isso sem login para vídeos públicos, e o [ADR 0010](0010-instagram.md) criou o módulo de sites.

Verificado com o yt-dlp 2026.12.12:
- `/reel/<id>`, `/watch?v=<id>` e `/<página>/videos/<id>` dão o mesmo vídeo, com o mesmo id numérico;
- a duração vem; o tamanho, não;
- o endereço da miniatura é assinado, como no Instagram;
- no reel testado, o 1080p é só AV1; o H.264 vem num mp4 pronto de 720p, sem codec nem tamanho informados;
- `fb.watch` e `/share/` não trazem o id no link: só um redirecionamento o revela.

## Opções
| Opção | Prós | Contras |
|---|---|---|
| **Generalizar a extração do Instagram (`post.ts`)** | Um caminho só; o site novo entra com prefixo, link e mensagens | Mexe no código do Instagram |
| Um `facebook.ts` ao lado do `instagram.ts` | Não toca no Instagram | Duplica extração, miniatura e fluxo de carregamento |

## Decisão
- **Id `fb:<número>`** e link sempre remontado como `/watch/?v=<id>`, que serve também para reels. Links diferentes do mesmo vídeo viram a mesma faixa.
- **Mesmos padrões do Instagram:** sempre vídeo, título "autor - 1ª linha da legenda", id no nome do arquivo e miniatura no banco.
- **Qualidade:** a mesma regra dos outros sites, a maior até o teto, mesmo que seja AV1.
- **`fb.watch` e `/share/`** são recusados com a orientação de copiar o endereço completo.

## Consequências
- Sem migração de banco.
- O AV1 em 1080p pode não abrir em TVs e aparelhos antigos.
- O Facebook dá a mesma mensagem para vídeo privado, inexistente ou que exige login: o app mostra "não encontrado ou requer login".
- Para aceitar links de compartilhamento depois, será preciso seguir o redirecionamento antes de identificar o vídeo.
