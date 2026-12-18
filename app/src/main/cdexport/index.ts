import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import {
  IpcChannels,
  type CdEvent,
  type CdExportItem,
  type CdExportRequest,
  type CdExportState,
  type CdPlaylistItem,
  type CdScanResult,
  type CdSourceTrack
} from '@shared/ipc'
import { buildCue, discFolder, safeName, trackFileName, type CueTrack } from '@shared/cdexport'
import { AUDIO_EXTENSIONS } from '@shared/duplicates'
import { broadcast } from '../events'
import { resolveFfmpeg } from '../deps'
import { resolveFiles } from '../library'
import { execCapture, run, type RunHandle } from '../runner'
import { measureArgs, mp3Args, parseLoudnorm, parseProbe, parseProgressLine, probeArgs, wavArgs, type LoudnessMeasure, type ProbeInfo } from './args'

// Exportar para CD / MP3 (F7): lê arquivos já baixados (playlist ou pasta), converte com o ffmpeg
// em cópias separadas (MP3/CDn, Audio/CDn + .cue) e nunca altera os originais.

/** Nome da pasta de exportação; ignorada ao ler uma pasta recursivamente. */
export const EXPORT_DIR_NAME = 'CD export'

const PROBE_CONCURRENCY = 8
const EMIT_MS = 250

const emptyState = (): CdExportState => ({
  running: false, outDir: null, items: [], cueFiles: [], canceled: false, startedAt: null, finishedAt: null
})

let state: CdExportState = emptyState()
const handles = new Set<RunHandle>()
let pendingItems = new Map<string, CdExportItem>()
let emitTimer: NodeJS.Timeout | null = null

const send = (e: CdEvent): void => broadcast(IpcChannels.cdEvent, e)

function flushItems(): void {
  if (emitTimer) clearTimeout(emitTimer)
  emitTimer = null
  if (!pendingItems.size) return
  send({ type: 'items', items: [...pendingItems.values()] })
  pendingItems = new Map()
}

function touch(item: CdExportItem, patch: Partial<CdExportItem>): void {
  Object.assign(item, patch)
  pendingItems.set(item.id, { ...item })
  emitTimer ??= setTimeout(flushItems, EMIT_MS)
}

function emitState(): void {
  flushItems()
  send({ type: 'state', state })
}

export function getCdState(): CdExportState {
  return state
}

// ---------- leitura (ffprobe) ----------

/** Executa `fn` para cada item com no máximo `limit` em paralelo, preservando a ordem do resultado. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function probe(ffprobe: string, file: string): Promise<(ProbeInfo & { sizeBytes: number }) | null> {
  const { code, stdout } = await execCapture(ffprobe, probeArgs(file), 30_000)
  if (code !== 0) return null
  const info = parseProbe(stdout)
  if (!info || !info.durationSec) return null
  const size = await stat(file).then((s) => s.size).catch(() => 0)
  return { ...info, sizeBytes: size }
}

const isAudioFile = (name: string): boolean => AUDIO_EXTENSIONS.includes(extname(name).slice(1).toLowerCase())

/** Título a partir do nome do arquivo: sem extensão e sem prefixo de numeração ("001 - "). */
const titleFromFile = (file: string): string =>
  basename(file, extname(file)).replace(/^\d{1,4}\s*[-.]\s*/, '').trim() || basename(file)

/** Lê os arquivos de áudio de uma pasta (ordem natural pelo caminho: "2 - x" antes de "10 - y"). */
export async function scanFolder(dir: string, recursive: boolean): Promise<CdScanResult> {
  const { ffprobe } = await resolveFfmpeg()
  const entries = await readdir(dir, { withFileTypes: true, recursive })
  const files = entries
    .filter((e) => e.isFile() && isAudioFile(e.name))
    .map((e) => join(e.parentPath, e.name))
    // não relê exportações anteriores
    .filter((f) => !relative(dir, f).split(sep).slice(0, -1).includes(EXPORT_DIR_NAME))
    .sort((a, b) => relative(dir, a).localeCompare(relative(dir, b), undefined, { numeric: true, sensitivity: 'base' }))

  const probed = await pool(files, PROBE_CONCURRENCY, (f) => probe(ffprobe, f))
  const tracks: CdSourceTrack[] = []
  const unreadable: string[] = []
  probed.forEach((p, i) => {
    const filePath = files[i]
    if (!p) return void unreadable.push(filePath)
    tracks.push({
      key: filePath, filePath, title: p.title ?? titleFromFile(filePath), artist: p.artist,
      durationSec: p.durationSec, hasCover: p.hasCover, sizeBytes: p.sizeBytes, origin: 'folder'
    })
  })
  return { tracks, unreadable }
}

/** Arquivos já baixados das faixas da playlist (faixas sem arquivo ficam de fora). */
export async function resolvePlaylist(outputDir: string, items: CdPlaylistItem[]): Promise<CdScanResult> {
  const { ffprobe } = await resolveFfmpeg()
  const paths = await resolveFiles(outputDir, items.map((i) => ({ videoId: i.videoId, title: i.title })))
  const found = items.map((item, i) => ({ item, path: paths[i] })).filter((x): x is { item: CdPlaylistItem; path: string } => !!x.path)
  const probed = await pool(found, PROBE_CONCURRENCY, (x) => probe(ffprobe, x.path))
  const tracks: CdSourceTrack[] = []
  const unreadable: string[] = []
  probed.forEach((p, i) => {
    const { item, path } = found[i]
    if (!p) return void unreadable.push(path)
    tracks.push({
      key: item.key, filePath: path, title: item.title,
      artist: p.artist ?? item.channel?.replace(/ - Topic$/, '') ?? null,
      durationSec: p.durationSec ?? item.duration, hasCover: p.hasCover, sizeBytes: p.sizeBytes, origin: 'playlist'
    })
  })
  return { tracks, unreadable }
}

// ---------- exportação ----------

/** `<base>/<nome>`; se já existir com conteúdo, `<nome> (2)`, `(3)`… (nunca mistura nem apaga exportações). */
async function uniqueDir(base: string, name: string): Promise<string> {
  const clean = safeName(name, 80)
  for (let i = 1; ; i++) {
    const dir = join(base, i === 1 ? clean : `${clean} (${i})`)
    if (!existsSync(dir)) return dir
    const content = await readdir(dir).catch(() => ['?'])
    if (!content.length) return dir
  }
}

interface Work {
  track: CdSourceTrack
  items: CdExportItem[]
}

/** Executa o ffmpeg e acompanha o progresso pelo `-progress pipe:1`. */
async function runFfmpeg(
  bin: string,
  args: string[],
  durationSec: number | null,
  onPercent: (p: number) => void
): Promise<{ ok: boolean; killed: boolean; error: string }> {
  const errLines: string[] = []
  const handle = run(bin, args, {
    onStdout: (line) => {
      const t = parseProgressLine(line)
      if (t != null && durationSec) onPercent(Math.min(99, (t / durationSec) * 100))
    },
    onStderr: (line) => {
      errLines.push(line)
      if (errLines.length > 20) errLines.shift()
    }
  })
  handles.add(handle)
  const { code, killed } = await handle.done
  handles.delete(handle)
  return { ok: code === 0 && !killed, killed, error: errLines.join('\n').trim() || `ffmpeg saiu com código ${code}` }
}

async function measure(ffmpeg: string, input: string): Promise<LoudnessMeasure | null> {
  const lines: string[] = []
  const handle = run(ffmpeg, measureArgs(input), { onStderr: (l) => lines.push(l) })
  handles.add(handle)
  const { code, killed } = await handle.done
  handles.delete(handle)
  return code === 0 && !killed ? parseLoudnorm(lines.join('\n')) : null
}

async function processWork(w: Work, req: CdExportRequest, ffmpeg: string): Promise<void> {
  if (state.canceled) {
    for (const it of w.items) touch(it, { status: 'canceled' })
    return
  }
  // volume uniforme: mede uma vez por faixa e reaproveita no MP3 e no WAV
  let m: LoudnessMeasure | null = null
  if (req.options.normalize) {
    for (const it of w.items) touch(it, { status: 'running', percent: 0 })
    m = await measure(ffmpeg, w.track.filePath)
  }
  for (const it of w.items) {
    if (state.canceled) {
      touch(it, { status: 'canceled' })
      continue
    }
    touch(it, { status: 'running', percent: 0 })
    const part = `${it.outPath}.part`
    const total = (it.kind === 'mp3' ? req.plans.mp3 : req.plans.audio)?.[it.disc - 1]?.length ?? it.trackNo
    const args =
      it.kind === 'mp3'
        ? mp3Args({
            input: w.track.filePath,
            output: part,
            measure: m,
            cover: req.options.cover === 'small' && w.track.hasCover,
            tags: req.options.showNames ? { title: w.track.title, artist: w.track.artist, album: `${safeName(req.name, 80)} CD${it.disc}` } : null,
            track: { n: it.trackNo, total }
          })
        : wavArgs(w.track.filePath, part, m)
    const res = await runFfmpeg(ffmpeg, args, w.track.durationSec, (p) => touch(it, { percent: p }))
    if (res.ok) {
      try {
        await rename(part, it.outPath)
        touch(it, { status: 'done', percent: 100 })
      } catch (e) {
        touch(it, { status: 'error', error: (e as Error).message })
      }
    } else {
      await rm(part, { force: true })
      touch(it, res.killed || state.canceled ? { status: 'canceled' } : { status: 'error', error: res.error })
    }
  }
}

/** Um .cue por CD de áudio, com as faixas convertidas com sucesso. */
async function writeCues(req: CdExportRequest, items: CdExportItem[], byKey: Map<string, CdSourceTrack>): Promise<string[]> {
  const out: string[] = []
  const discs = new Map<number, CdExportItem[]>()
  for (const it of items) if (it.kind === 'wav' && it.status === 'done') discs.set(it.disc, [...(discs.get(it.disc) ?? []), it])
  for (const [disc, list] of discs) {
    list.sort((a, b) => a.trackNo - b.trackNo)
    const cueTracks: CueTrack[] = list.map((it) => {
      const t = byKey.get(it.trackKey)
      return { fileName: basename(it.outPath), title: t?.title ?? it.title, artist: t?.artist ?? null }
    })
    const path = join(dirname(list[0].outPath), `CD${disc}.cue`)
    // UTF-8 com BOM: o ImgBurn reconhece nomes de arquivo Unicode
    await writeFile(path, '﻿' + buildCue(`${req.name} CD${disc}`, cueTracks, req.options.showNames), 'utf8')
    out.push(path)
  }
  return out
}

export async function startExport(req: CdExportRequest): Promise<{ outDir: string }> {
  if (state.running) throw new Error('Já existe uma exportação em andamento.')
  if (!req.tracks.length) throw new Error('Nenhuma faixa para exportar.')
  if (!req.plans.mp3 && !req.plans.audio) throw new Error('Escolha pelo menos um tipo de CD (MP3 ou áudio).')
  const { ffmpeg } = await resolveFfmpeg()

  const outDir = await uniqueDir(req.baseDir, req.name || 'Export')
  const byKey = new Map(req.tracks.map((t) => [t.key, t]))
  const items: CdExportItem[] = []
  const addPlan = (kind: 'mp3' | 'wav', plan: string[][] | null): void => {
    plan?.forEach((keys, di) => {
      const folder = join(outDir, kind === 'mp3' ? 'MP3' : 'Audio', discFolder(kind === 'mp3' ? 'mp3' : 'audio', di + 1, req.options.mp3Media))
      keys.forEach((key, ti) => {
        const t = byKey.get(key)
        if (!t) return
        items.push({
          id: `${kind}:${di + 1}:${ti + 1}`, trackKey: key, kind, disc: di + 1, trackNo: ti + 1, title: t.title,
          outPath: join(folder, trackFileName(ti + 1, t.title, kind)), status: 'queued', percent: 0, error: null
        })
      })
    })
  }
  addPlan('mp3', req.plans.mp3)
  addPlan('wav', req.plans.audio)
  for (const dir of new Set(items.map((it) => dirname(it.outPath)))) await mkdir(dir, { recursive: true })

  state = { running: true, outDir, items, cueFiles: [], canceled: false, startedAt: Date.now(), finishedAt: null }
  emitState()

  // uma unidade de trabalho por faixa de origem (mede o volume uma vez), na ordem das faixas
  const works: Work[] = req.tracks
    .map((track) => ({ track, items: items.filter((it) => it.trackKey === track.key) }))
    .filter((w) => w.items.length)
  const concurrency = Math.max(1, Math.min(4, Math.floor(cpus().length / 2)))

  void (async () => {
    try {
      await pool(works, concurrency, (w) => processWork(w, req, ffmpeg))
      state.cueFiles = await writeCues(req, items, byKey)
    } catch (e) {
      for (const it of items) if (it.status === 'queued' || it.status === 'running') touch(it, { status: 'error', error: (e as Error).message })
    } finally {
      state.running = false
      state.finishedAt = Date.now()
      emitState()
    }
  })()

  return { outDir }
}

export async function cancelExport(): Promise<void> {
  if (!state.running) return
  state.canceled = true
  await Promise.allSettled([...handles].map((h) => h.kill()))
}
