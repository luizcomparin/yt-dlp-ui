import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EnqueueDownload, EnqueueItem, QueueEvent } from '@shared/ipc'

// Fila de ponta a ponta com o yt-dlp simulado: banco em memória, arquivos de verdade numa pasta temporária.

interface Proc { args: string[]; finish(content: string, ext?: string): void; progress(name: string): void }

const h = vi.hoisted(() => ({ dir: '', procs: [] as unknown[], events: [] as unknown[] }))
const procs = h.procs as Proc[]

vi.mock('../events', () => ({ broadcast: (_c: string, e: unknown) => h.events.push(e) }))
vi.mock('../settings/store', () => ({
  getSettings: () => ({ outputDir: h.dir, outputTemplate: '%(title)s.%(ext)s', antiBlock: 'safe', mediaType: 'video', audioFormat: 'best', videoQuality: '720', videoContainer: 'mp4', limitRate: '', extraArgs: '', cookiesBrowser: '', cookiesProfile: '', cookiesFile: '' })
}))
vi.mock('../deps', () => ({ resolveToolPaths: async () => ({ ytdlp: 'yt-dlp', ffmpegDir: 'ff', deno: null }) }))
vi.mock('../errors', () => ({ recordError: () => {} }))
vi.mock('../system/notify', () => ({ notifyCooldown: () => {}, notifyQueueFinished: () => {}, setTaskbarProgress: () => {} }))
vi.mock('../runner', () => ({
  execCapture: async () => ({ code: 0, stdout: '', stderr: '' }),
  run: (_bin: string, args: string[], o: { onStdout(l: string): void }) => {
    let end: (r: { code: number | null; killed: boolean }) => void
    const done = new Promise<{ code: number | null; killed: boolean }>((r) => (end = r))
    const title = args.at(-1)!
    const path = (ext: string): string => args[args.indexOf('-o') + 1].replace('%(title)s', title).replace('%(ext)s', ext)
    h.procs.push({
      args,
      progress: (name: string) => {
        const filename = join(h.dir, name)
        writeFileSync(`${filename}.part`, 'x')
        o.onStdout(`[ytui:progress] ${JSON.stringify({ status: 'downloading', filename, downloaded_bytes: 1, total_bytes: 2 })}`)
      },
      finish: (content: string, ext = 'mp4') => {
        const file = join(h.dir, path(ext))
        writeFileSync(file, content)
        const at = args.indexOf('--download-archive')
        if (at >= 0) writeFileSync(args[at + 1], `youtube ${title}\n`, { flag: 'a' })
        o.onStdout(`[ytui:file] ${JSON.stringify(file)}`)
        end({ code: 0, killed: false })
      }
    } satisfies Proc)
    return { pid: 1, done, kill: async () => end({ code: null, killed: true }) }
  }
}))

let q: typeof import('./manager')
let db: typeof import('../db')

beforeEach(async () => {
  vi.resetModules()
  h.dir = mkdtempSync(join(tmpdir(), 'ytui-queue-'))
  h.procs.length = 0
  h.events.length = 0
  db = await import('../db')
  db.openDb(':memory:')
  q = await import('./manager')
  q.initQueue()
})
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 300)) // último lote de eventos
  db.closeDb()
  rmSync(h.dir, { recursive: true, force: true })
})

const video = (id: string, label: string, container: 'mp4' | 'mkv' = 'mp4'): EnqueueDownload => ({ media: 'video', format: `${id}+ba`, container, formatId: id, label })
const HD = video('136', '720p · h264')
const FHD = video('137', '1080p · h264')
const item = (videoId: string, download: EnqueueDownload): EnqueueItem => ({ videoId, url: videoId, title: videoId, playlistId: null, download })
const jobs = () => q.listQueue().jobs.map((j) => [j.videoId, j.status, j.formatLabel])
const started = (n: number) => vi.waitFor(() => expect(procs.length).toBe(n), 3000)
const status = (i: number, s: string) => vi.waitFor(() => expect(q.listQueue().jobs[i]?.status).toBe(s), 3000)
const media = () => readdirSync(h.dir).filter((f) => !f.startsWith('.')).sort()

describe('trocar o formato', () => {
  it('atualiza o que espera e recomeça o que está baixando, limpando as duas partes do vídeo', async () => {
    q.addToQueue([item('a', HD), item('b', HD)])
    await started(1)
    procs[0].progress('a.f136.mp4')
    procs[0].progress('a.f140.m4a')
    const ids = q.listQueue().jobs.map((j) => j.id)
    expect(await q.setFormat(ids.map((id) => ({ id, download: FHD })))).toBe(2)
    await started(2)
    expect(procs[1].args).toContain('137+ba')
    expect(procs[1].args.at(-1)).toBe('a') // mantém a posição
    expect(media()).toEqual([])
    expect(jobs()).toEqual([['a', 'running', '1080p · h264'], ['b', 'queued', '1080p · h264']])
  })

  it('mesma extensão: o antigo só é substituído quando o novo termina', async () => {
    q.addToQueue([item('a', HD)])
    await started(1)
    procs[0].finish('720')
    await status(0, 'done')
    q.addToQueue([item('a', FHD)])
    await started(2)
    expect(procs[1].args).not.toContain('--download-archive')
    expect(readFileSync(join(h.dir, 'a.mp4'), 'utf8')).toBe('720')
    procs[1].finish('1080')
    await status(1, 'done')
    expect(media()).toEqual(['a.mp4'])
    expect(readFileSync(join(h.dir, 'a.mp4'), 'utf8')).toBe('1080')
    const last = (h.events as QueueEvent[]).filter((e) => e.type === 'archived').at(-1)
    expect(last).toMatchObject({ formats: [{ formatId: '137', label: '1080p · h264' }] })
  })

  it('extensão diferente: ficam os dois; no mesmo formato, pula', async () => {
    q.addToQueue([item('a', HD)])
    await started(1)
    procs[0].finish('720')
    await status(0, 'done')
    q.addToQueue([item('a', video('136', '720p · h264', 'mkv'))])
    await started(2)
    procs[1].finish('mkv', 'mkv')
    await status(1, 'done')
    expect(media()).toEqual(['a.mkv', 'a.mp4'])
    q.addToQueue([item('a', HD)])
    await status(2, 'skipped')
    expect(procs.length).toBe(2)
  })

  it('adicionar de novo com outro formato atualiza o item que espera', async () => {
    q.addToQueue([item('a', HD), item('b', HD)])
    await started(1)
    expect(q.addToQueue([item('b', FHD)])).toEqual({ added: 0, retried: 0, updated: 1, skippedDuplicates: 0 })
    expect(jobs()[1]).toEqual(['b', 'queued', '1080p · h264'])
  })
})

describe('regra pelo painel da fila', () => {
  it('usa os formatos guardados do vídeo; sem eles, o seletor genérico', async () => {
    const formats = [['136', 720], ['137', 1080]].map(([formatId, quality]) => ({ formatId, ext: 'mp4', vcodec: 'avc1', width: null, height: quality, quality, fps: 30, tbr: 1, filesize: 1, filesizeIsEstimate: false, dynamicRange: 'SDR' }))
    db.getDb().prepare("INSERT INTO videos (id, title, video_formats_json, enriched_at, updated_at) VALUES ('b', 'b', ?, 1, 1)").run(JSON.stringify(formats))
    q.addToQueue([item('a', HD), item('b', HD), item('c', HD)])
    await started(1)
    const [, b, c] = q.listQueue().jobs
    expect(await q.setRule(b.id, 'rule:video:1080')).toBe(1)
    expect(await q.setRule(c.id, 'rule:video:1080')).toBe(1)
    expect(await q.setRule(c.id, 'inválida')).toBe(0)
    const now = q.listQueue().jobs
    expect(now[1]).toMatchObject({ formatId: '137', formatLabel: '1080p · h264', status: 'queued' })
    expect(now[2]).toMatchObject({ formatId: null, formatLabel: 'até 1080p' })
    expect(now[2].format).toContain('height<=1080')
  })

  it('não troca o tipo se o vídeo já tem um item do outro tipo', async () => {
    const audio: EnqueueDownload = { media: 'audio', format: '251', container: null, formatId: '251', label: 'opus 137k' }
    q.addToQueue([item('x', HD), item('a', HD), item('a', audio)])
    await started(1)
    expect(await q.setRule(q.listQueue().jobs[2].id, 'rule:video:1080')).toBe(0)
    expect(q.listQueue().jobs[2].media).toBe('audio')
  })
})

describe('esvaziar', () => {
  it('remove tudo que não terminou, para o download e não começa outro', async () => {
    q.addToQueue([item('a', HD), item('b', HD), item('c', HD)])
    await started(1)
    procs[0].finish('720')
    await started(2)
    procs[1].progress('b.f136.mp4')
    expect(await q.clearByStatus(['queued', 'running', 'paused', 'error'])).toBe(2)
    await new Promise((r) => setTimeout(r, 100))
    expect(jobs()).toEqual([['a', 'done', '720p · h264']])
    expect(procs.length).toBe(2)
    expect(media()).toEqual(['a.mp4'])
    // dá para adicionar de novo
    expect(q.addToQueue([item('b', FHD)]).added).toBe(1)
    await started(3)
    expect(existsSync(join(h.dir, 'b.f136.mp4.part'))).toBe(false)
  })

  it('remover o que está baixando passa para o próximo', async () => {
    q.addToQueue([item('a', HD), item('b', HD)])
    await started(1)
    await q.removeJob(q.listQueue().jobs[0].id)
    await started(2)
    expect(procs[1].args.at(-1)).toBe('b')
  })
})
