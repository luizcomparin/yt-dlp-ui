# Módulo: posts (Instagram e Facebook) e sites

> Arquivos: `src/shared/sites.ts`, `src/main/playlist/post.ts`, `src/main/playlist/share.ts`
> Decisões: [ADR 0010](../decisoes/0010-instagram.md) (Instagram e módulo de sites), [ADR 0011](../decisoes/0011-facebook.md) (Facebook) e [ADR 0012](../decisoes/0012-facebook-compartilhamento.md) (links de compartilhamento)

## Responsabilidade
- **`sites.ts`:** tudo o que muda entre YouTube, Instagram e Facebook e é puro (link, id, título, nome do arquivo). Usado pelo main e pela UI.
- **`post.ts`:** extrai um post e o converte para os tipos do app. A fila, o banco e a tabela são os mesmos do YouTube.

## Fluxo
```
playlist:load(url) ── parsePostUrl → videoId (link do Instagram ou Facebook que não é de um vídeo → erro)
  0. link de compartilhamento do Facebook ── videoId pelo cache (link já carregado) ou resolveShareUrl (redirecionamento)
  1. cache     ── playlist "video:ig:<código>" ou "video:fb:<id>", como no YouTube (cacheOnly para aqui)
  2. extração  ── yt-dlp --ignore-errors -f ba/b --print "[ytui:info] {campos}" -- <watchUrl(videoId)>
                  (com as pausas do perfil anti-bloqueio e os cookies)
  3. post      ── parsePost → faixa já enriquecida; vários itens (tem playlist_id) → erro
  4. miniatura ── baixada uma vez, reduzida a 160 px e guardada em videos.thumbnail (data: URL)
  5. "info" + "tracks" + "listed" + "enriched"
```

No download, a fila acrescenta ao comando comum:
- `--parse-metadata "<título da lista>:%(title)s"` (`titleArgs`, com `%` e `:` escapados);
- ` [%(id)s]` no nome do arquivo (`siteTemplate`), se o template do usuário ainda não tiver o id.

## Interface (`sites.ts`)
| Função | Uso |
|---|---|
| `siteOf(videoId)`, `isPostVideo`, `siteVideoId`, `postVideoId` | Site do vídeo; tirar e pôr o prefixo (`ig:`, `fb:`) |
| `watchUrl(videoId)` | Link do vídeo no site dele |
| `siteOfUrl`, `parsePostUrl` | Reconhecer o link. Instagram: `/p/`, `/reel/`, `/reels/`, `/tv/`, com ou sem o usuário. Facebook: `/reel/<id>`, `/watch?v=<id>`, `/watch/live/?v=<id>`, `/video.php?v=<id>`, `/story.php?story_fbid=<id>`, `/<página>/videos/<id>` |
| `isFacebookShareUrl` | `fb.watch/<código>`, `/share/r/<código>`, `/share/v/<código>`: aceitos, mas o id só vem de `resolveShareUrl` |
| `postTitle` | "autor - 1ª linha da legenda" |
| `fileTitle`, `siteTemplate` | Nome do arquivo esperado (marca "já existe na pasta") e template `-o` |

O tipo padrão (vídeo) fica em `defaultMediaFor`, no [media](media.md).

## Erros e casos de borda
| Situação | Mensagem |
|---|---|
| Perfil, stories, link `/share/` | "Do Instagram, só links de posts e reels…" |
| Facebook: perfil, `/share/p/` | "Do Facebook, só links de vídeos e reels…" |
| Facebook: compartilhamento expirado, privado ou que não é vídeo | "Esse link de compartilhamento do Facebook não leva a um vídeo público…" |
| Facebook: privado, inexistente ou exige login | "vídeo não encontrado ou requer login (configure cookies…)" |
| Carrossel | "Esse post do Instagram é um carrossel…" |
| Instagram: post privado, inexistente ou acesso anônimo negado | "requer login (configure cookies…)". O yt-dlp não diferencia os três |
| Post só com foto | "não há vídeo nesse link" |
| Miniatura não baixou | A faixa fica sem miniatura; tenta de novo no próximo carregamento |

- **Vídeo mudo:** sem formato de áudio conhecido, o seletor aceita só o vídeo.
- **Cookies:** o botão "testar" das configurações testa um vídeo do YouTube, não o Instagram nem o Facebook.

## Validação do Instagram (2026-12-29, yt-dlp 2026.12.12)
App compilado, com dados temporários e o padrão em Áudio:
- **Reel público:** faixa com título, data e miniatura; "1080p · vp9" na coluna Formato; mp4 1080x1920 com áudio AAC, capa e tags; marca "vídeo baixado" e linha `instagram <código>` no archive.
- **Perfil, carrossel de 3 vídeos e post inexistente:** as mensagens da tabela.
- **Vídeo do YouTube** somado à mesma lista: sem mudança.
- **Não testado:** post privado com cookies, post só com foto, post mudo e bloqueio 429 reais.

## Validação do Facebook (2026-12-29, yt-dlp 2026.12.12)
App compilado, com dados temporários e o padrão em Áudio:
- **Reel público:** faixa com título, duração e miniatura; mp4 em 1080p (AV1) com áudio AAC, título gravado e linha `facebook <id>` no archive.
- **O mesmo vídeo por `/watch?v=`:** reconhecido como a mesma faixa, sem duplicar.
- **Perfil e reel inexistente:** as mensagens da tabela.
- **Compartilhamento (links públicos reais):** `/share/r/`, `/share/v/` (que levou a `story.php`) e `fb.watch` carregam; o mesmo reel pelo endereço direto não duplica; um `fb.watch` expirado dá a mensagem da tabela; ao reabrir o app, a lista volta do cache sem abrir os links de novo.
- **Reel do Instagram e vídeo do YouTube** na mesma lista: carregam como antes.
- **Não testado:** vídeo privado com cookies, post com vários vídeos, transmissão ao vivo e bloqueio 429 reais.

## Testes
`sites.test.ts`, `post.test.ts`, `share.test.ts`, e casos dos dois sites em `media.test.ts`, `args.test.ts`, `errors.test.ts`, `library.test.ts`, `policy.test.ts` e `clipboard.test.ts`.
