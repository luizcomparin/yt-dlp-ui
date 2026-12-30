// Visão da fila (painel): seções por status, colapsáveis, e ordenação dentro de cada seção.
// Funções puras (queueView.test.ts).
import type { JobStatus, MediaKind, QueueJob } from '@shared/ipc'
import { mediaKey } from '@shared/media'

export type QueueGroup = 'running' | 'queued' | 'paused' | 'done' | 'error'

/**
 * Seções na ordem em que aparecem no painel. Erros vêm antes dos concluídos para não ficarem
 * escondidos depois de centenas de itens concluídos. "Pausados" só aparece quando há algum.
 */
export const QUEUE_GROUPS: Array<{ id: QueueGroup; label: string; cls: string }> = [
  { id: 'running', label: 'Baixando', cls: 'text-sky-300' },
  { id: 'queued', label: 'Na fila', cls: 'text-white/60' },
  { id: 'paused', label: 'Pausados', cls: 'text-amber-300' },
  { id: 'error', label: 'Erros', cls: 'text-rose-300' },
  { id: 'done', label: 'Concluídos', cls: 'text-emerald-400' }
]

export function groupOf(status: JobStatus): QueueGroup {
  switch (status) {
    case 'running':
    case 'queued':
    case 'paused':
    case 'error':
      return status
    default:
      return 'done' // done + skipped (já existia)
  }
}

export type QueueSort = 'queue' | 'finished-desc' | 'finished-asc'

export const QUEUE_SORTS: Array<{ id: QueueSort; label: string }> = [
  { id: 'queue', label: 'Ordem da fila' },
  { id: 'finished-desc', label: 'Término: mais recente' },
  { id: 'finished-asc', label: 'Término: mais antigo' }
]

/** Valor lembrado de versões antigas (ex.: "erros primeiro", que as seções tornaram inútil) volta para a ordem da fila. */
export const normalizeSort = (s: unknown): QueueSort => (QUEUE_SORTS.some((o) => o.id === s) ? (s as QueueSort) : 'queue')

export function countByGroup(jobs: QueueJob[]): Record<QueueGroup, number> {
  const out: Record<QueueGroup, number> = { running: 0, queued: 0, paused: 0, done: 0, error: 0 }
  for (const j of jobs) out[groupOf(j.status)]++
  return out
}

/**
 * Ordena (sem mutar a entrada). Empates, e jobs sem data de término nas ordenações por término
 * (que vão para o fim), seguem a ordem da fila (`position`).
 */
export function sortJobs(jobs: QueueJob[], sort: QueueSort): QueueJob[] {
  const byPos = (a: QueueJob, b: QueueJob): number => a.position - b.position
  if (sort === 'queue') return [...jobs].sort(byPos)
  const sign = sort === 'finished-desc' ? -1 : 1
  return [...jobs].sort((a, b) => {
    if (a.finishedAt == null && b.finishedAt == null) return byPos(a, b)
    if (a.finishedAt == null) return 1
    if (b.finishedAt == null) return -1
    return (a.finishedAt - b.finishedAt) * sign || byPos(a, b)
  })
}

/** Aberta/fechada escolhida pelo usuário, por seção. Sem escolha vale o padrão (`isOpen`). */
export type SectionOverride = Partial<Record<QueueGroup, boolean>>

/** Padrão: aberta se tiver itens, fechada se estiver vazia. */
export const isOpen = (override: SectionOverride, g: QueueGroup, count: number): boolean => override[g] ?? count > 0

/** Item da lista virtualizada: cabeçalho de seção, linha de job ou aviso de seção aberta e vazia. */
export type QueueItem =
  | { kind: 'header'; group: QueueGroup; count: number; open: boolean }
  | { kind: 'job'; id: string }
  | { kind: 'empty'; group: QueueGroup }

/** Achata as seções numa lista só, para virtualizar (a fila pode ter centenas de itens). */
export function buildItems(jobs: QueueJob[], sort: QueueSort, override: SectionOverride): QueueItem[] {
  const byGroup: Record<QueueGroup, QueueJob[]> = { running: [], queued: [], paused: [], done: [], error: [] }
  for (const j of sortJobs(jobs, sort)) byGroup[groupOf(j.status)].push(j)
  const items: QueueItem[] = []
  for (const g of QUEUE_GROUPS) {
    const list = byGroup[g.id]
    if (g.id === 'paused' && list.length === 0) continue
    const open = isOpen(override, g.id, list.length)
    items.push({ kind: 'header', group: g.id, count: list.length, open })
    if (!open) continue
    if (list.length === 0) items.push({ kind: 'empty', group: g.id })
    else for (const j of list) items.push({ kind: 'job', id: j.id })
  }
  return items
}

/**
 * Cabeçalho fixo no topo ao rolar: o da seção cujo cabeçalho já passou do topo (`start < scrollOffset`).
 * `offset` (≤ 0) empurra o fixo para cima quando o cabeçalho da próxima seção chega nele.
 * `headers` vem na ordem da lista, com a posição (`start`) de cada cabeçalho.
 */
export function stickyHeader(
  headers: Array<{ index: number; start: number }>,
  scrollOffset: number,
  height: number
): { index: number; offset: number } | null {
  let cur = -1
  for (let k = 0; k < headers.length && headers[k].start < scrollOffset; k++) cur = k
  if (cur < 0) return null
  const next = headers[cur + 1]
  return { index: headers[cur].index, offset: next ? Math.min(0, next.start - scrollOffset - height) : 0 }
}

/**
 * Seções que acabaram de esvaziar perdem a escolha do usuário e voltam ao padrão (fechadas).
 * Retorna o mesmo objeto se nada mudou.
 */
export function resetEmptied(override: SectionOverride, prev: Record<QueueGroup, number>, next: Record<QueueGroup, number>): SectionOverride {
  let out = override
  for (const g of QUEUE_GROUPS) {
    if (prev[g.id] > 0 && next[g.id] === 0 && g.id in out) {
      if (out === override) out = { ...override }
      delete out[g.id]
    }
  }
  return out
}

/** Status que "Esvaziar" remove: tudo que não terminou (os concluídos têm o "Limpar"). */
export const UNFINISHED: JobStatus[] = ['queued', 'running', 'paused', 'error']

/** Item não concluído do vídeo, procurando nos tipos na ordem dada. */
export function unfinishedJob(jobs: Record<string, QueueJob>, byVideo: Record<string, string>, videoId: string, kinds: MediaKind[]): QueueJob | null {
  for (const kind of kinds) {
    const job = jobs[byVideo[mediaKey(kind, videoId)]]
    if (job && UNFINISHED.includes(job.status)) return job
  }
  return null
}
