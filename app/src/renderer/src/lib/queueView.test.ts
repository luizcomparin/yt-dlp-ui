import { describe, expect, it } from 'vitest'
import type { JobStatus, QueueJob } from '@shared/ipc'
import { buildItems, countByGroup, normalizeSort, resetEmptied, sortJobs, stickyHeader, unfinishedJob, type QueueItem } from './queueView'

const job = (position: number, status: JobStatus, finishedAt: number | null = null): QueueJob => ({
  id: `j${position}`, videoId: `v${position}`, playlistId: null, url: '', title: `t${position}`, position, media: 'audio', format: 'bestaudio', container: null, formatId: null, formatLabel: null, status, attempts: 0,
  progress: null, postprocessor: null, outputDir: 'C:\\M', filePath: null, error: null, errorKind: null, command: null,
  createdAt: 0, startedAt: null, finishedAt
})

const jobs = [
  job(1, 'done', 300),
  job(2, 'error', 200),
  job(3, 'queued'),
  job(4, 'skipped', 100),
  job(5, 'running'),
  job(6, 'queued'),
  job(7, 'done', 500)
]
const pos = (js: QueueJob[]): number[] => js.map((j) => j.position)
const show = (items: QueueItem[]): string[] =>
  items.map((i) => (i.kind === 'header' ? `${i.open ? '▾' : '▸'}${i.group}:${i.count}` : i.kind === 'job' ? i.id : `(vazio ${i.group})`))

describe('sortJobs', () => {
  it('ordem da fila', () => {
    expect(pos(sortJobs([...jobs].reverse(), 'queue'))).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
  it('término mais recente / mais antigo, sem término no fim', () => {
    expect(pos(sortJobs(jobs, 'finished-desc'))).toEqual([7, 1, 2, 4, 3, 5, 6])
    expect(pos(sortJobs(jobs, 'finished-asc'))).toEqual([4, 2, 1, 7, 3, 5, 6])
  })
  it('não muta a entrada', () => {
    const copy = [...jobs]
    sortJobs(jobs, 'finished-desc')
    expect(jobs).toEqual(copy)
  })
})

describe('buildItems', () => {
  it('seções na ordem, com itens; pausados some quando vazio', () => {
    expect(show(buildItems(jobs, 'queue', {}))).toEqual(['▾running:1', 'j5', '▾queued:2', 'j3', 'j6', '▾error:1', 'j2', '▾done:3', 'j1', 'j4', 'j7'])
  })
  it('seções vazias ficam fechadas por padrão', () => {
    expect(show(buildItems([job(1, 'done', 1)], 'queue', {}))).toEqual(['▸running:0', '▸queued:0', '▸error:0', '▾done:1', 'j1'])
  })
  it('a escolha do usuário vale sobre o padrão (inclusive abrir uma vazia)', () => {
    expect(show(buildItems([job(1, 'done', 1), job(2, 'paused')], 'queue', { done: false, error: true }))).toEqual([
      '▸running:0', '▸queued:0', '▾paused:1', 'j2', '▾error:0', '(vazio error)', '▸done:1'
    ])
  })
  it('ordena dentro de cada seção', () => {
    expect(show(buildItems(jobs, 'finished-desc', {})).slice(-4)).toEqual(['▾done:3', 'j7', 'j1', 'j4'])
  })
})

describe('stickyHeader', () => {
  const headers = [
    { index: 0, start: 0 },
    { index: 3, start: 100 },
    { index: 9, start: 400 }
  ]
  it('nada fixo no topo da lista', () => {
    expect(stickyHeader(headers, 0, 34)).toBeNull()
  })
  it('fixa o cabeçalho da seção que está no topo', () => {
    expect(stickyHeader(headers, 10, 34)).toEqual({ index: 0, offset: 0 })
    expect(stickyHeader(headers, 200, 34)).toEqual({ index: 3, offset: 0 })
    expect(stickyHeader(headers, 1000, 34)).toEqual({ index: 9, offset: 0 })
  })
  it('o próximo cabeçalho empurra o fixo para cima', () => {
    expect(stickyHeader(headers, 80, 34)).toEqual({ index: 0, offset: -14 })
    expect(stickyHeader(headers, 66, 34)).toEqual({ index: 0, offset: 0 })
  })
})

describe('resetEmptied', () => {
  const zero = { running: 0, queued: 0, paused: 0, done: 0, error: 0 }
  it('seção que esvaziou volta ao padrão', () => {
    expect(resetEmptied({ queued: false, done: false }, { ...zero, queued: 2, done: 1 }, { ...zero, done: 1 })).toEqual({ done: false })
  })
  it('sem mudança devolve o mesmo objeto (inclusive vazia aberta pelo usuário)', () => {
    const o = { error: true }
    expect(resetEmptied(o, zero, zero)).toBe(o)
  })
})

describe('countByGroup / normalizeSort', () => {
  it('conta por grupo (skipped conta como concluído)', () => {
    expect(countByGroup(jobs)).toEqual({ running: 1, queued: 2, paused: 0, done: 3, error: 1 })
  })
  it('ordenação antiga volta para a ordem da fila', () => {
    expect(normalizeSort('errors-first')).toBe('queue')
    expect(normalizeSort('finished-asc')).toBe('finished-asc')
  })
})

describe('unfinishedJob', () => {
  it('acha o item não concluído, no tipo pedido primeiro', () => {
    const audio = job(1, 'queued')
    const video = { ...job(2, 'running'), videoId: 'v1', media: 'video' as const }
    const jobs = { j1: audio, j2: video }
    const byVideo = { v1: 'j1', 'video:v1': 'j2' }
    expect(unfinishedJob(jobs, byVideo, 'v1', ['video', 'audio'])?.id).toBe('j2')
    expect(unfinishedJob({ ...jobs, j2: { ...video, status: 'done' } }, byVideo, 'v1', ['video', 'audio'])?.id).toBe('j1')
    expect(unfinishedJob(jobs, byVideo, 'outro', ['video', 'audio'])).toBeNull()
  })
})
