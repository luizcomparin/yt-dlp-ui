import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm } from 'node:fs/promises'
import { basename, dirname, extname, join, parse, resolve } from 'node:path'
import type { MediaKind } from '@shared/ipc'
import { isPostSite, postVideoId } from '@shared/sites'

/** Nome do download archive do yt-dlp, um por pasta de destino (R9). */
export const ARCHIVE_NAME = '.yt-dlp-archive.txt'
/** Archive dos vídeos: separado, para baixar o vídeo de uma música que já está na pasta como áudio (e vice-versa). */
export const VIDEO_ARCHIVE_NAME = '.yt-dlp-archive-video.txt'

export const archiveFileFor = (outputDir: string, media: MediaKind = 'audio'): string =>
  join(outputDir, media === 'video' ? VIDEO_ARCHIVE_NAME : ARCHIVE_NAME)

/** Converte o conteúdo do archive ("youtube <id>", "instagram <código>", "facebook <id>" ou "twitter <id>" por linha) em ids do app. */
export function parseArchive(content: string): string[] {
  const ids: string[] = []
  for (const line of content.split(/\r?\n/)) {
    const [extractor, id] = line.trim().split(/\s+/)
    if (!id) continue
    const site = extractor.toLowerCase()
    if (site === 'youtube') ids.push(id)
    else if (isPostSite(site)) ids.push(postVideoId(site, id))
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
  const files = [`${full}.part`, `${full}.ytdl`, full, `${base}.jpg`, `${base}.webp`, `${base}.png`]
  // vídeo: cada parte tem o format_id no nome ("Título.f137.mp4", no X "Título.fhls-718.mp4"); a thumbnail não
  const whole = base.replace(/\.f(?:\d|hls-|http-)[\w-]*$/, '')
  if (whole !== base) files.push(`${whole}.jpg`, `${whole}.webp`, `${whole}.png`)
  return files
}

/** Pedaços de um download HLS interrompido (X): "<arquivo>.part-Frag12", com ou sem ".part" no fim. */
async function fragmentFiles(outputDir: string, tempPath: string): Promise<string[]> {
  const full = resolve(outputDir, tempPath)
  const prefix = `${basename(full)}.part-Frag`
  const names = await readdir(dirname(full)).catch(() => [])
  return names.filter((n) => n.startsWith(prefix)).map((n) => join(dirname(full), n))
}

/** Apaga os temporários de cada `filename` do progresso (num vídeo são dois: a imagem e o áudio). */
export async function removePartialFiles(outputDir: string, tempPaths: Iterable<string>): Promise<void> {
  const paths = [...tempPaths]
  const fragments = await Promise.all(paths.map((p) => fragmentFiles(outputDir, p)))
  const files = new Set([...paths.flatMap((p) => partialFiles(outputDir, p)), ...fragments.flat()])
  // arquivo ainda preso por outro programa: fica no disco, sem interromper o resto
  await Promise.all([...files].map((f) => rm(f, { force: true, maxRetries: 3 }).catch(() => {})))
}

// ---------- baixar de novo em outro formato ----------

const REDOWNLOAD_MARK = '.ytui-novo'

/** Nome provisório: o arquivo antigo fica intacto até o novo terminar (e o yt-dlp não acha que já baixou). */
export const redownloadTemplate = (template: string): string => template.replace(/(\.%\(ext\)s)?$/, `${REDOWNLOAD_MARK}$1`)

const freeName = (path: string): string => {
  const { dir, name, ext } = parse(path)
  let n = 2
  while (existsSync(join(dir, `${name} (${n})${ext}`))) n++
  return join(dir, `${name} (${n})${ext}`)
}

const samePath = (a: string, b: string): boolean => resolve(a).toLowerCase() === resolve(b).toLowerCase()

/**
 * Dá o nome definitivo ao arquivo baixado de novo: o mesmo do que já existia (`previous`, do mais recente
 * para o mais antigo). Mesma extensão substitui o antigo; extensão diferente fica ao lado dele.
 * Arquivo antigo preso (aberto num player): os dois ficam, e `locked` avisa.
 */
export async function placeRedownload(file: string, previous: string[]): Promise<{ path: string; locked: boolean }> {
  const ext = extname(file)
  const base = previous.find((p) => extname(p).toLowerCase() === ext.toLowerCase()) ?? previous[0]
  let target = join(dirname(base), parse(base).name + ext)
  const own = previous.some((p) => samePath(p, target))
  if (!own && existsSync(target)) target = freeName(target) // é de outro vídeo: nunca sobrescreve
  await mkdir(dirname(target), { recursive: true })
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await rename(file, target) // substitui de uma vez, sem um momento em que nenhum dos dois existe
      return { path: target, locked: false }
    } catch {
      await new Promise((r) => setTimeout(r, 300)) // o antivírus costuma segurar arquivos recém-criados
    }
  }
  const other = freeName(target)
  await rename(file, other)
  return { path: other, locked: true }
}
