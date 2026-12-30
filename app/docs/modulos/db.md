# Módulo: db

> Arquivos: `src/main/db/index.ts` (conexão + migrações), `src/main/db/library.ts` (repositório de playlists/vídeos)
> Fase: 2 · Decisão: [ADR 0002](../decisoes/0002-sqlite.md)

## Responsabilidade
Persistir o cache de playlists e vídeos em `%APPDATA%\yt-dlp UI\app.db` (SQLite, modo WAL). Guarda também a fila de download (fase 4) e o log de erros (fase 5).

## Fluxo
1. `openDb(dbFile())` no startup do app aplica as migrações pendentes. Cada migração roda numa transação e incrementa `PRAGMA user_version`.
2. `createLibrary(db)` cria o repositório com statements preparados. Ele recebe o `db` por parâmetro, para poder ser testado com `':memory:'`.
3. `closeDb()` no `before-quit`.

## Esquema

**Migração 1 (fase 2):**
| Tabela | Conteúdo |
|---|---|
| `playlists` | `id` (o `list=` ou `video:<id>`), url, título, canal, contagem, `is_single`, `fetched_at` |
| `videos` | Dados por vídeo, compartilhados entre playlists: título, canal, duração, `upload_date`, disponibilidade + motivo, tamanho (e se é estimado), `best_format_json`, `formats_json` (o campo `original` de cada formato é recalculado na leitura, para caches gravados antes dele), `enriched_at` |
| `playlist_items` | (playlist, vídeo, posição). Reescrita a cada listagem |

**Migração 2 (fase 4):** tabela `jobs`, a fila de download. Ver [queue](queue.md#persistência).

**Migração 3 (fase 5):** tabela `errors`, o log de falhas. Ver [errors](errors.md).

**Migração 4 (fase 7):** tabela `downloads` (onde cada vídeo foi salvo). Ver [extras](extras.md).

**Migração 5:** tabela `replacements` (faixa da playlist trocada por outro vídeo). Ver [replace](replace.md).

**Migração 6 (vídeo):** `videos.video_formats_json` (formatos de vídeo; `NULL` = enriquecido antes, `Track.videoFormats = null`); `jobs.media` e `jobs.container`; `downloads` recriada com `media` na chave `(video_id, output_dir, media)`, com as linhas antigas como `audio`. Ver [ADR 0008](../decisoes/0008-video-e-formato-por-faixa.md).

**Migração 7 (Instagram):** `videos.thumbnail`, a miniatura guardada como `data:` URL (`NULL` = endereço fixo do YouTube, pelo id). Vídeos do Instagram têm id `ig:<código>`; os do Facebook, `fb:<id>`, e também guardam a miniatura. Ver [ADR 0010](../decisoes/0010-instagram.md) e [ADR 0011](../decisoes/0011-facebook.md).

**Migração 8 (formato baixado):** `jobs.format_id` e `jobs.format_label`; `downloads` recriada com `ext` na chave `(video_id, output_dir, media, ext)`, `format_id`, `format_label` e `container`. O formato dos downloads antigos vem do job, quando ele ainda existe; o rótulo é completado ao abrir o app (`labelOldDownloads`). `NULL` = não se sabe. Ver [ADR 0013](../decisoes/0013-trocar-formato-na-fila.md).

## Regras de atualização
| Situação | Comportamento |
|---|---|
| Nova listagem flat | **Não apaga** dados do enriquecimento (data, tamanho, formatos) |
| Flat traz `[Private video]` ou `[Deleted video]` | Marca a disponibilidade, mas **preserva o título já conhecido**. Útil para saber qual música sumiu |
| Disponibilidade na flat | Só sobrescreve quando a listagem traz informação concreta (privado/removido/restrito) |
| Sumiu o título de um vídeo disponível | Volta a `pending` e é re-enriquecido |
| Voltou o título de um vídeo **privado/removido** | Volta a `pending` e é re-enriquecido |
| Vídeo `unavailable` com título (Content ID, bloqueio regional) | **Não** é re-checado a cada listagem |
| Vídeo repetido na mesma playlist | Fica só na 1ª posição |

## Interface (`Library`)
| Método | Uso |
|---|---|
| `upsertPlaylist`, `getPlaylist` | Metadados da playlist |
| `upsertFlatEntry` | Dados da listagem flat |
| `saveEnriched`, `markUnavailable` | Resultado do enriquecimento |
| `setPlaylistItems` | Ordem atual da playlist |
| `getPlaylistTracks`, `getTrack` | Leitura como `Track` (tipo compartilhado com a UI) |

## Dependências
`node:sqlite` (embutido no Node/Electron).

## Testes
`library.test.ts`: ordem, reescrita de itens, duplicatas, preservação do enriquecimento e do título de vídeo privado.
