import { readFile, rm } from 'node:fs/promises'
import { join, parse, resolve } from 'node:path'
import type { MediaKind } from '@shared/ipc'
import { postVideoId } from '@shared/sites'

/** Nome do download archive do yt-dlp, um por pasta de destino (R9). */
export const ARCHIVE_NAME = '.yt-dlp-archive.txt'
/** Archive dos vídeos: separado, para baixar o vídeo de uma música que já está na pasta como áudio (e vice-versa). */
export const VIDEO_ARCHIVE_NAME = '.yt-dlp-archive-video.txt'

export const archiveFileFor = (outputDir: string, media: MediaKind = 'audio'): string =>
  join(outputDir, media === 'video' ? VIDEO_ARCHIVE_NAME : ARCHIVE_NAME)

/** Converte o conteúdo do archive ("youtube <id>", "instagram <código>" ou "facebook <id>" por linha) em ids do app. */
export function parseArchive(content: string): string[] {
  const ids: string[] = []
  for (const line of content.split(/\r?\n/)) {
    const [extractor, id] = line.trim().split(/\s+/)
    if (!id) continue
    const site = extractor.toLowerCase()
    if (site === 'youtube') ids.push(id)
    else if (site === 'instagram' || site === 'facebook') ids.push(postVideoId(site, id))
  }
  return ids
}

export async function readArchiveIds(outputDir: string, media: MediaKind = 'audio'): Promise<string[]> {
  try {
    return parseArchive(await readFile(archiveFileFor(outputDir, media), 'utf8'))
  } catch {
    return [] // ainda não existe
  }
}

/**
 * Arquivos temporários de um download incompleto, a partir do `filename` informado no progresso
 * (ex.: "C:\Music\Título.webm"): .part, .ytdl, o próprio arquivo (se morto antes da extração)
 * e a thumbnail baixada para embutir.
 */
export function partialFiles(outputDir: string, tempPath: string): string[] {
  const full = resolve(outputDir, tempPath)
  const { dir, name } = parse(full)
  const base = join(dir, name)
  return [`${full}.part`, `${full}.ytdl`, full, `${base}.jpg`, `${base}.webp`, `${base}.png`]
}

export async function removePartialFiles(outputDir: string, tempPath: string | null): Promise<void> {
  if (!tempPath) return
  await Promise.all(partialFiles(outputDir, tempPath).map((f) => rm(f, { force: true })))
}
