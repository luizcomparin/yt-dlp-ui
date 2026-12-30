import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import type { DownloadedFormat, FolderInfo, M3uRequest, M3uResult, MediaKind, VideoContainer } from '@shared/ipc'
import { mediaFileKey, nameKey } from '@shared/duplicates'
import { labelOfFormat, mediaKey } from '@shared/media'
import { fileTitle, isPostVideo } from '@shared/sites'
import { buildM3u, m3uFileName, type M3uItem } from '@shared/m3u'
import { getDb, transaction } from '../db'
import { createLibrary } from '../db/library'
import { readArchiveIds } from '../queue/files'
import { getSettings } from '../settings/store'
import { execCapture } from '../runner'

// Biblioteca local (fase 7): onde cada vídeo foi salvo, duplicadas na pasta e geração de M3U.

const sameDir = (a: string, b: string): boolean => resolve(a).toLowerCase() === resolve(b).toLowerCase()

/**
 * Registra o arquivo final de um download concluído. Áudio e vídeo do mesmo vídeo, e extensões diferentes,
 * são registros separados; baixar de novo com a mesma extensão substitui o registro (e o arquivo).
 */
export function recordDownload(videoId: string, outputDir: string, format: DownloadedFormat, filePath: string, title: string): void {
  getDb()
    .prepare(
      `INSERT INTO downloads (video_id, output_dir, media, ext, file_path, title, format_id, format_label, container, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(video_id, output_dir, media, ext) DO UPDATE SET file_path = excluded.file_path, title = excluded.title,
         format_id = excluded.format_id, format_label = excluded.format_label, container = excluded.container, created_at = excluded.created_at`
    )
    .run(videoId, outputDir, format.media, extname(filePath).slice(1).toLowerCase(), filePath, title, format.formatId, format.label, format.container, Date.now())
}

/** Rótulo ("720p · h264") de um format_id, pelos formatos guardados do vídeo; null = não está mais neles. */
export function storedFormatLabel(videoId: string, formatId: string): string | null {
  const t = createLibrary(getDb()).getTrack(videoId, 0)
  return t && labelOfFormat(t, formatId)
}

/**
 * Completa o rótulo dos downloads de antes da migração 8. No Instagram e no Facebook o format_id muda a cada
 * consulta: sem rótulo ele não serve para comparar, e o formato fica como desconhecido.
 */
export function labelOldDownloads(): void {
  const db = getDb()
  const old = db.prepare('SELECT rowid AS id, video_id, format_id FROM downloads WHERE format_id IS NOT NULL AND format_label IS NULL').all() as unknown as Array<{ id: number; video_id: string; format_id: string }>
  if (!old.length) return
  const update = db.prepare('UPDATE downloads SET format_id = ?, format_label = ? WHERE rowid = ?')
  transaction(db, () => {
    for (const r of old) {
      const label = storedFormatLabel(r.video_id, r.format_id)
      if (label || isPostVideo(r.video_id)) update.run(label ? r.format_id : null, label, r.id)
    }
  })
}

interface DownloadRow {
  video_id: string
  output_dir: string
  media: MediaKind
  file_path: string
  format_id: string | null
  format_label: string | null
  container: VideoContainer | null
}

const COLUMNS = 'video_id, output_dir, media, file_path, format_id, format_label, container'

/** Do mais antigo para o mais recente. */
const allDownloads = (): DownloadRow[] =>
  getDb().prepare(`SELECT ${COLUMNS} FROM downloads ORDER BY created_at`).all() as unknown as DownloadRow[]

const formatOf = (r: DownloadRow): DownloadedFormat => ({ media: r.media, formatId: r.format_id, label: r.format_label, container: r.container })

/** O que o app já baixou deste vídeo nesta pasta, no tipo dado (mais recente primeiro). */
export function downloadsOf(videoId: string, outputDir: string, media: MediaKind): Array<{ filePath: string; format: DownloadedFormat }> {
  const rows = getDb()
    .prepare(`SELECT ${COLUMNS} FROM downloads WHERE video_id = ? AND media = ? ORDER BY created_at DESC`)
    .all(videoId, media) as unknown as DownloadRow[]
  return rows.filter((r) => sameDir(r.output_dir, outputDir)).map((r) => ({ filePath: r.file_path, format: formatOf(r) }))
}

/** Arquivos de mídia da pasta (só o primeiro nível), indexados pela chave de nome (`mediaFileKey`: vídeo com "video:"). */
async function mediaFilesByKey(outputDir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  let entries: string[] = []
  try {
    entries = await readdir(outputDir)
  } catch {
    return out // pasta ainda não existe
  }
  for (const name of entries) {
    const k = mediaFileKey(name)
    if (k && !out[k]) out[k] = name
  }
  return out
}

export async function folderInfo(outputDir: string, videoIds: string[]): Promise<FolderInfo> {
  const [audioIds, videoArchived, fileKeys] = await Promise.all([
    readArchiveIds(outputDir, 'audio'),
    readArchiveIds(outputDir, 'video'),
    mediaFilesByKey(outputDir)
  ])
  const archivedIds = [...audioIds, ...videoArchived.map((id) => mediaKey('video', id))]
  const elsewhere: Record<string, string> = {}
  const formats: Record<string, DownloadedFormat[]> = {}
  const wanted = new Set(videoIds)
  for (const r of allDownloads()) {
    const key = mediaKey(r.media, r.video_id)
    if (sameDir(r.output_dir, outputDir)) (formats[key] ??= []).push(formatOf(r))
    else if (wanted.has(r.video_id) && existsSync(r.file_path)) elsewhere[key] = r.output_dir
  }
  return { archivedIds, formats, fileKeys, elsewhere }
}

/**
 * Localiza o arquivo baixado de cada vídeo na pasta (ou null), na ordem de tipos dada
 * (ex.: ['audio'] para o CD; ['audio', 'video'] para o M3U):
 *  1) registro em `downloads` (download feito pelo app nessa pasta), se o arquivo ainda existir;
 *  2) arquivo na pasta cujo nome corresponda ao título (downloads antigos/externos).
 */
export async function resolveFiles(
  outputDir: string,
  items: Array<{ videoId: string; title: string | null }>,
  media: MediaKind[] = ['audio']
): Promise<Array<string | null>> {
  const files = await mediaFilesByKey(outputDir)
  const recorded = new Map(
    allDownloads()
      // com mais de um arquivo (extensões diferentes), vale o mais recente que ainda existe
      .filter((r) => sameDir(r.output_dir, outputDir) && existsSync(r.file_path))
      .map((r) => [mediaKey(r.media, r.video_id), r.file_path])
  )
  return items.map(({ videoId, title }) => {
    for (const m of media) {
      const fromDb = recorded.get(mediaKey(m, videoId))
      if (fromDb) return fromDb
      const name = title ? files[mediaKey(m, nameKey(fileTitle(videoId, title)))] : undefined
      if (name) return join(outputDir, name)
    }
    return null
  })
}

/** Gera <pasta>/<playlist>.m3u8 com as faixas encontradas (ver `resolveFiles`), na ordem dada. */
export async function writeM3u(req: M3uRequest): Promise<M3uResult> {
  const lib = createLibrary(getDb())
  const tracks = req.videoIds.map((id) => lib.getTrack(id, 0))
  // o tipo padrão primeiro; o outro cobre faixas baixadas só no outro tipo
  const media: MediaKind[] = getSettings().mediaType === 'video' ? ['video', 'audio'] : ['audio', 'video']
  const found = await resolveFiles(
    req.outputDir,
    req.videoIds.map((videoId, i) => ({ videoId, title: tracks[i]?.title ?? null })),
    media
  )

  const items: M3uItem[] = []
  const paths: string[] = []
  let missing = 0
  found.forEach((path, i) => {
    if (!path) {
      missing++
      return
    }
    const fileName = basename(path)
    const t = tracks[i]
    items.push({ fileName, title: t?.title ?? fileName, durationSec: t?.duration ?? null })
    paths.push(join(req.outputDir, fileName))
  })
  if (!items.length) return { path: null, written: 0, missing, dated: 0 }
  const path = join(req.outputDir, m3uFileName(req.playlistTitle))
  await writeFile(path, buildM3u(items), 'utf8')
  const dated = getSettings().orderFileDates ? await setDatesInOrder(paths) : 0
  return { path, written: items.length, missing, dated }
}

/**
 * Datas em sequência (1 min de intervalo) na ordem dada, terminando "agora": ordenar a pasta por data
 * (criação ou modificação) reproduz a ordem da playlist, inclusive para faixas baixadas depois
 * (re-tentativas, substituições).
 * - modificação: fs.utimes (Node)
 * - criação: Node não altera no Windows → um único PowerShell para todos os arquivos (lista em JSON UTF-8)
 */
export async function setDatesInOrder(paths: string[]): Promise<number> {
  const end = Date.now()
  const stamps = paths.map((p, i) => ({ p, t: new Date(end - (paths.length - 1 - i) * 60_000) }))
  let ok = 0
  for (const { p, t } of stamps) {
    try {
      await utimes(p, t, t)
      ok++
    } catch {
      // arquivo sumiu/travado: segue com os outros
    }
  }
  if (process.platform === 'win32' && ok) {
    const dir = await mkdtemp(join(tmpdir(), 'ytui-dates-'))
    const list = join(dir, 'list.json')
    try {
      await writeFile(list, JSON.stringify(stamps.map(({ p, t }) => ({ p, t: t.toISOString() }))), 'utf8')
      const script =
        '$ErrorActionPreference = "SilentlyContinue"; ' +
        `$items = Get-Content -Raw -Encoding UTF8 -LiteralPath '${list.replace(/'/g, "''")}' | ConvertFrom-Json; ` +
        'foreach ($i in $items) { $f = Get-Item -LiteralPath $i.p; if ($f) { $f.CreationTime = [DateTime]::Parse($i.t).ToLocalTime() } }'
      await execCapture('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], 120_000)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  return ok
}
