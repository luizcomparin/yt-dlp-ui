import { nativeImage } from 'electron'
import type { PlaylistInfo } from '@shared/ipc'
import { instagramTitle, instagramVideoId, watchUrl } from '@shared/sites'
import { run, type RunHandle } from '../runner'
import { buildPostArgs } from '../ytdlp/args'
import { FLAT_FIELDS, INFO_FIELDS, parseEnrichInfo, parseFlatEntry, type EnrichedInfo, type FlatEntry } from '../ytdlp/info'
import { parseLine } from '../ytdlp/parse'

// Posts e reels do Instagram com um vídeo (ADR 0010). Diferente do YouTube, não há listagem rápida:
// uma extração só já traz título, formatos e miniatura.

export const UNSUPPORTED_INSTAGRAM_LINK = 'Do Instagram, só links de posts e reels (instagram.com/p/… ou /reel/…) são suportados.'
const CAROUSEL = 'Esse post do Instagram é um carrossel (vários itens). Por enquanto, só posts com um único vídeo são suportados.'

const FIELDS = [...new Set([...FLAT_FIELDS, ...INFO_FIELDS, 'description', 'thumbnail'])]

export interface InstagramPost {
  flat: FlatEntry
  info: EnrichedInfo
  playlist: PlaylistInfo
  thumbnailUrl: string | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** Converte o JSON do yt-dlp; `url` é o link que o usuário colou. Lança erro legível se for carrossel. */
export function parseInstagramPost(j: Record<string, unknown>, url: string): InstagramPost | null {
  const code = str(j.id)
  if (!code) return null
  if (j.playlist_id) throw new Error(CAROUSEL)
  const id = instagramVideoId(code)
  const title = instagramTitle(str(j.channel) ?? str(j.uploader), str(j.description), code)
  const flat = parseFlatEntry({ ...j, id, title })
  const info = parseEnrichInfo({ ...j, id })
  if (!flat || !info) return null
  return {
    flat,
    info,
    playlist: { id: `video:${id}`, url, title, channel: flat.channel, count: 1, isSingleVideo: true },
    thumbnailUrl: str(j.thumbnail)
  }
}

export interface PostResult {
  cancelled: boolean
  data: Record<string, unknown> | null
  /** Última mensagem de erro do yt-dlp (se houver). */
  error: string | null
  warnings: string[]
}

/** Extrai o post pelo código. Num carrossel, fica com o 1º item (basta para reconhecê-lo). */
export function extractPost(ytdlp: string, denoPath: string | null, code: string, extraArgs: string[]): { handle: RunHandle; result: Promise<PostResult> } {
  const data: Array<Record<string, unknown>> = []
  const errors: string[] = []
  const warnings: string[] = []
  const onLine = (line: string): void => {
    const p = parseLine(line)
    if (p.type === 'info') data.push(p.data)
    else if (p.type === 'error') errors.push(p.message)
    else if (p.type === 'warning') warnings.push(p.message)
  }
  const handle = run(ytdlp, buildPostArgs(watchUrl(instagramVideoId(code)), FIELDS, denoPath, extraArgs), { onStdout: onLine, onStderr: onLine })
  const result = handle.done.then(({ code: exit, killed }) => ({
    cancelled: killed,
    data: data[0] ?? null,
    error: errors.at(-1) ?? (exit !== 0 ? `yt-dlp saiu com código ${exit}` : null),
    warnings
  }))
  return { handle, result }
}

/**
 * Miniatura reduzida como `data:` URL, para guardar no banco: o endereço do Instagram expira em dias
 * e a CSP da janela não carrega imagens de outros sites. `null` se não der (a faixa fica sem miniatura).
 */
export async function fetchThumbnail(url: string): Promise<string | null> {
  try {
    if (new URL(url).protocol !== 'https:') return null
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()))
    if (img.isEmpty()) return null
    return `data:image/jpeg;base64,${img.resize({ width: 160, quality: 'good' }).toJPEG(80).toString('base64')}`
  } catch {
    return null
  }
}
