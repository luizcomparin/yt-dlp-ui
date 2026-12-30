# ADR 0012: links de compartilhamento do Facebook

- **Status:** aceita (substitui a parte da [ADR 0011](0011-facebook.md) que recusava `fb.watch` e `/share/`)
- **Data:** 2026-12-29

## Contexto
"Copiar link" no celular dá `facebook.com/share/r/<código>`, `/share/v/<código>` ou `fb.watch/<código>`. Nenhum traz o id do vídeo, e o yt-dlp não os abre (`Unsupported URL`).

Verificado com links públicos reais:
- a primeira resposta é um redirecionamento (302) cujo `Location` já traz o id: `/reel/<id>`, `/watch/?v=<id>`, `/<página>/videos/<id>` ou `/story.php?story_fbid=<id>`;
- `story_fbid` funciona como id em `/watch/?v=`;
- um link expirado leva a `/watch/` sem id, ou não redireciona;
- com `User-Agent` de navegador, a resposta é 400; com o padrão do Node, funciona.

## Opções
| Opção | Prós | Contras |
|---|---|---|
| **Ler o `Location` no processo principal** | Uma requisição curta, sem abrir a página | Depende de o Facebook continuar redirecionando no servidor |
| Resolver numa janela oculta do Electron | Funciona mesmo com redirecionamento por JavaScript | Pesado; carrega a página e os rastreadores |
| yt-dlp | Nada a escrever | Não suporta |

## Decisão
- `playlist/share.ts` segue até 4 redirecionamentos, só entre links de compartilhamento do Facebook, e para no primeiro endereço de vídeo.
- Depois disso, o vídeo segue o caminho dos outros (`fb:<id>`): o mesmo vídeo por outro link não se repete.
- O link de compartilhamento fica gravado na playlist do cache, mesmo que o vídeo seja carregado depois pelo endereço direto. Reabrir o app encontra o vídeo por ele, sem abrir o link de novo.

## Consequências
- Sem migração de banco.
- A resolução não usa os cookies configurados: o link de um vídeo privado é recusado. O endereço completo continua sendo a alternativa.
- `/share/p/` (posts) e `/share/<código>` não são oferecidos ao copiar, porque costumam ser fotos ou textos.
