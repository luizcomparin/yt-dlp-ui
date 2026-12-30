# Módulo: instagram (posts e reels) e sites

> Arquivos: `src/shared/sites.ts`, `src/main/playlist/instagram.ts`
> Decisão: [ADR 0010](../decisoes/0010-instagram.md)

## Responsabilidade
- **`sites.ts`:** tudo o que muda entre YouTube e Instagram e é puro (link, id, título, nome do arquivo). Usado pelo main e pela UI.
- **`instagram.ts`:** extrai um post e o converte para os tipos do app. A fila, o banco e a tabela são os mesmos do YouTube.

## Fluxo
```
playlist:load(url) ── parseInstagramUrl → código (link do Instagram que não é post/reel → erro)
  1. cache     ── playlist "video:ig:<código>", como no YouTube (cacheOnly para aqui)
  2. extração  ── yt-dlp --ignore-errors -f ba/b --print "[ytui:info] {campos}" -- https://www.instagram.com/p/<código>/
                  (com as pausas do perfil anti-bloqueio e os cookies)
  3. post      ── parseInstagramPost → faixa já enriquecida; carrossel (tem playlist_id) → erro
  4. miniatura ── baixada uma vez, reduzida a 160 px e guardada em videos.thumbnail (data: URL)
  5. "info" + "tracks" + "listed" + "enriched"
```

No download, a fila acrescenta ao comando comum:
- `--parse-metadata "<título da lista>:%(title)s"` (`titleArgs`, com `%` e `:` escapados);
- ` [%(id)s]` no nome do arquivo (`siteTemplate`), se o template do usuário ainda não tiver o id.

## Interface (`sites.ts`)
| Função | Uso |
|---|---|
| `siteOf(videoId)`, `siteVideoId`, `instagramVideoId` | Site do vídeo; tirar e pôr o prefixo `ig:` |
| `watchUrl(videoId)` | Link do vídeo no site dele |
| `isInstagramUrl`, `parseInstagramUrl` | Reconhecer o link (`/p/`, `/reel/`, `/reels/`, `/tv/`, com ou sem o usuário) |
| `instagramTitle` | "autor - 1ª linha da legenda" |
| `fileTitle`, `siteTemplate` | Nome do arquivo esperado (marca "já existe na pasta") e template `-o` |

O tipo padrão (vídeo) fica em `defaultMediaFor`, no [media](media.md).

## Erros e casos de borda
| Situação | Mensagem |
|---|---|
| Perfil, stories, link `/share/` | "Do Instagram, só links de posts e reels…" |
| Carrossel | "Esse post do Instagram é um carrossel…" |
| Post privado, inexistente ou acesso anônimo negado | "requer login (configure cookies…)". O yt-dlp não diferencia os três |
| Post só com foto | "não há vídeo nesse link" |
| Miniatura não baixou | A faixa fica sem miniatura; tenta de novo no próximo carregamento |

- **Vídeo mudo:** sem formato de áudio conhecido, o seletor aceita só o vídeo.
- **Cookies:** o botão "testar" das configurações testa um vídeo do YouTube, não o Instagram.

## Validação (2026-12-29, yt-dlp 2026.12.12)
App compilado, com dados temporários e o padrão em Áudio:
- **Reel público:** faixa com título, data e miniatura; "1080p · vp9" na coluna Formato; mp4 1080x1920 com áudio AAC, capa e tags; marca "vídeo baixado" e linha `instagram <código>` no archive.
- **Perfil, carrossel de 3 vídeos e post inexistente:** as mensagens da tabela.
- **Vídeo do YouTube** somado à mesma lista: sem mudança.
- **Não testado:** post privado com cookies, post só com foto, post mudo e bloqueio 429 reais.

## Testes
`sites.test.ts`, `instagram.test.ts`, e casos do Instagram em `media.test.ts`, `args.test.ts`, `errors.test.ts`, `library.test.ts`, `policy.test.ts` e `clipboard.test.ts`.
