import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { JobStatus, QueueJob } from '@shared/ipc'
import { changeJobFormat, useQueue } from '@renderer/store/queue'
import { playlistIdOf, usePlaylist } from '@renderer/store/playlist'
import { usePersistentState } from '@renderer/lib/usePersistentState'
import { formatBytes, formatEta } from '@renderer/lib/format'
import {
  buildItems,
  countByGroup,
  isOpen,
  normalizeSort,
  QUEUE_GROUPS,
  QUEUE_SORTS,
  resetEmptied,
  type QueueGroup,
  type QueueItem,
  type QueueSort,
  stickyHeader,
  UNFINISHED,
  unfinishedJob,
  type SectionOverride
} from '@renderer/lib/queueView'
import { FormatRuleOptions } from './FormatRuleOptions'
import { Icon, ui } from './ui'

export const JOB_STATUS: Record<JobStatus, { label: string; cls: string }> = {
  queued: { label: 'na fila', cls: 'text-white/50' },
  running: { label: 'baixando', cls: 'text-sky-400' },
  paused: { label: 'pausado', cls: 'text-amber-300' },
  done: { label: 'concluído', cls: 'text-emerald-400' },
  skipped: { label: 'já baixado', cls: 'text-emerald-400/70' },
  error: { label: 'erro', cls: 'text-rose-400' }
}

/** Altura estimada por tipo de linha (a real é medida: cards de erro/download são mais altos). */
const estimateHeight = (status: JobStatus | undefined): number => (status === 'running' ? 92 : status === 'error' ? 110 : 34)

const iconBtn = 'rounded p-1 text-white/40 hover:bg-white/10 hover:text-white'

/** Remove da fila tudo que está nesses status, com confirmação. */
function removeAll(statuses: JobStatus[], count: number, what: string): void {
  const items = count === 1 ? '1 item' : `${count} itens`
  if (confirm(`Remover ${items} da fila (${what})?\n\nDownloads incompletos são apagados. Os arquivos já baixados ficam, e dá para adicionar as faixas de novo pela lista.`))
    void window.api.queue.clear(statuses)
}

/** Seções com "Remover todos" no cabeçalho. */
const REMOVABLE: Partial<Record<QueueGroup, { status: JobStatus; what: string }>> = {
  queued: { status: 'queued', what: 'na fila' },
  paused: { status: 'paused', what: 'pausados' },
  error: { status: 'error', what: 'com erro' }
}

/** Contagem regressiva da pausa anti-bloqueio. */
function useCountdown(until: number | null): string | null {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!until) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [until])
  if (!until) return null
  const s = Math.max(0, Math.round((until - now) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Formato do item, como etiqueta; clicar abre as opções. Um <select> invisível por cima mantém o menu e o teclado nativos. */
function FormatPicker({ job: j, rowId }: { job: QueueJob; rowId: string | null }) {
  // o vídeo já tem outro item do outro tipo na fila: trocar o tipo deixaria dois iguais
  const other = j.media === 'video' ? 'audio' : 'video'
  const hide = useQueue((s) => (unfinishedJob(s.jobs, s.byVideo, j.videoId, [other])?.outputDir === j.outputDir ? other : null))
  const color = j.media === 'video' ? 'bg-violet-500/15 text-violet-300 hover:bg-violet-500/25' : 'bg-white/8 text-white/60 hover:bg-white/15'
  return (
    <span className={`relative inline-flex shrink-0 items-center gap-0.5 rounded px-1 text-[10px] leading-4 focus-within:ring-1 focus-within:ring-blue-500 ${color}`}>
      {j.formatLabel ?? (j.media === 'video' ? 'vídeo' : 'áudio')}
      <Icon name="chevronRight" size={9} className="rotate-90 opacity-60" />
      <select
        className="absolute inset-0 w-full cursor-pointer opacity-0"
        value=""
        onChange={(e) => void changeJobFormat(j.id, rowId, e.target.value)}
        aria-label={`Formato de ${j.title}`}
        title={j.status === 'running' ? 'Trocar o formato (o download recomeça)' : 'Trocar o formato. Sem a qualidade escolhida, baixa a melhor abaixo.'}
      >
        <option value="" disabled hidden>Formato…</option>
        <FormatRuleOptions hide={hide} />
      </select>
    </span>
  )
}

const QueueRow = memo(function QueueRow({ id }: { id: string }) {
  const j = useQueue((s) => s.jobs[id])
  const [showDetails, setShowDetails] = useState(false)
  // linha da lista carregada (mesmo vídeo, vindo da mesma playlist) que corresponde a este job
  const rowId = usePlaylist((s) => {
    if (!j) return null
    for (const [rowId, t] of Object.entries(s.tracks)) if (t.videoId === j.videoId && playlistIdOf(s, rowId) === j.playlistId) return rowId
    return null
  })
  const setReplacing = usePlaylist((s) => s.setReplacing)
  // posição: a da faixa na lista carregada (se a playlist dela estiver lá); senão, a posição na fila
  const playlistIndex = usePlaylist((s) => (rowId ? (s.tracks[rowId]?.index ?? null) : null))
  const queueRank = useQueue((s) => s.order.indexOf(id) + 1)
  if (!j) return null
  const st = JOB_STATUS[j.status]
  const p = j.progress
  const pct = p?.totalBytes ? Math.min(100, (p.downloadedBytes / p.totalBytes) * 100) : 0
  const label =
    j.status === 'running' && j.postprocessor
      ? `processando (${j.postprocessor})`
      : j.status === 'running' && !p
        ? 'preparando' // extraindo info / pausa anti-bloqueio antes do download
        : j.status === 'running'
          ? `baixando ${Math.round(pct)}%`
          : j.status === 'queued' && j.attempts > 0
            ? `nova tentativa (${j.attempts + 1})`
            : st.label

  const index = (
    <span
      className={`shrink-0 text-[11px] tabular-nums ${playlistIndex != null ? 'text-white/40' : 'text-white/25 italic'}`}
      title={playlistIndex != null ? `Posição ${playlistIndex} na playlist` : `Posição ${queueRank} na fila (playlist não carregada)`}
    >
      {String(playlistIndex ?? queueRank).padStart(2, '0')}
    </span>
  )
  const done = j.status === 'done' || j.status === 'skipped'
  const formatPicker = !done && <FormatPicker job={j} rowId={rowId} />
  const title = (cls: string): ReactNode => (
    <span className={`min-w-0 flex-1 truncate ${cls}`} title={[j.filePath ?? j.title, j.formatLabel && `Formato: ${j.formatLabel}`].filter(Boolean).join('\n')}>
      {j.media === 'video' && done && <span className="mr-1.5 rounded bg-violet-500/15 px-1 text-[10px] text-violet-300">{j.formatLabel ?? 'vídeo'}</span>}
      {j.title}
    </span>
  )
  const folderBtn = j.filePath && (
    <button className={iconBtn} onClick={() => void window.api.shell.showItem(j.filePath!)} title="Mostrar o arquivo na pasta" aria-label="Mostrar na pasta">
      <Icon name="folder" size={13} />
    </button>
  )
  const cmdBtn = j.command && (
    <button className={iconBtn} onClick={() => setShowDetails((v) => !v)} title="Ver o comando do yt-dlp" aria-label="Ver comando">
      <Icon name="code" size={13} />
    </button>
  )
  const removeBtn = (
    <button className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-rose-300" onClick={() => void window.api.queue.removeJob(id)} title="Remover da fila (apaga arquivos parciais)" aria-label="Remover da fila">
      <Icon name="x" size={13} />
    </button>
  )
  const details = showDetails && (
    <pre className="mt-2 max-h-40 overflow-auto rounded-md bg-black/40 p-2 font-mono text-[10px] break-all whitespace-pre-wrap text-white/70 select-text">
      {j.status === 'error' && j.error ? `${j.error}\n\n` : ''}
      {j.command}
    </pre>
  )

  // baixando: card com barra de progresso
  if (j.status === 'running') {
    return (
      <div className="px-2.5 py-1">
        <div className="rounded-lg border border-white/10 bg-white/4 px-3 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            {index}
            {title('font-semibold')}
            {formatPicker}
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded bg-white/10">
            <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${j.postprocessor ? 100 : pct}%` }} />
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-[11px]">
            <span className="shrink-0 text-blue-300">{label}</span>
            <span className="min-w-0 flex-1 truncate text-white/45 tabular-nums">
              {p?.speed ? `${formatBytes(p.speed)}/s · faltam ${formatEta(p.eta)}` : p ? `${formatBytes(p.downloadedBytes)} / ${formatBytes(p.totalBytes)}` : ''}
            </span>
            <button className={iconBtn} onClick={() => void window.api.queue.pauseJob(id)} title="Pausar" aria-label="Pausar">
              <Icon name="pause" size={13} />
            </button>
            {cmdBtn}
            {removeBtn}
          </div>
          {details}
        </div>
      </div>
    )
  }

  // erro: card vermelho com a mensagem e as ações
  if (j.status === 'error') {
    return (
      <div className="px-2.5 py-1">
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/7 px-3 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            {index}
            {title('font-semibold')}
            {formatPicker}
            {removeBtn}
          </div>
          {j.error && <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-rose-300" title={j.error}>{j.error}</p>}
          <div className="mt-2 flex items-center gap-1">
            <button className={ui.btn} onClick={() => void window.api.queue.retryJob(id)}>
              <Icon name="retry" size={12} /> Tentar de novo
            </button>
            {rowId && (
              <button className={ui.ghost} onClick={() => setReplacing(rowId)} title="Trocar por outro vídeo mantendo a posição na fila">
                <Icon name="swap" size={12} /> substituir
              </button>
            )}
            {(j.command || j.error) && (
              <button className={ui.ghost} onClick={() => setShowDetails((v) => !v)}>{showDetails ? 'ocultar' : 'detalhes'}</button>
            )}
          </div>
          {details}
        </div>
      </div>
    )
  }

  // na fila, pausado, concluído: uma linha só
  return (
    <div className="group px-2.5">
      <div className="flex h-8.5 items-center gap-2 rounded-md px-2 text-xs hover:bg-white/4">
        {done ? (
          <Icon name="check" size={13} className={j.status === 'skipped' ? 'text-emerald-400/60' : 'text-emerald-400'} />
        ) : j.status === 'paused' ? (
          <Icon name="pause" size={13} className="text-amber-300" />
        ) : (
          <Icon name="circle" size={13} className="text-white/30" />
        )}
        {index}
        {title(done ? 'text-white/80' : 'text-white/70')}
        {formatPicker}
        {/* status em texto (some no hover para dar lugar às ações) */}
        {!done && <span className={`shrink-0 text-[11px] group-hover:hidden ${st.cls}`}>{label}</span>}
        {j.status === 'skipped' && <span className="shrink-0 text-[11px] text-white/35 group-hover:hidden">{label}</span>}
        <span className={`shrink-0 items-center ${done ? 'flex' : 'hidden group-hover:flex'}`}>
          {j.status === 'queued' && (
            <button className={iconBtn} onClick={() => void window.api.queue.pauseJob(id)} title="Pausar" aria-label="Pausar">
              <Icon name="pause" size={13} />
            </button>
          )}
          {j.status === 'paused' && (
            <button className={iconBtn} onClick={() => void window.api.queue.resumeJob(id)} title="Retomar" aria-label="Retomar">
              <Icon name="play" size={13} />
            </button>
          )}
          {folderBtn}
          {cmdBtn}
        </span>
        {/* remover: sempre visível */}
        {removeBtn}
      </div>
      {details && <div className="px-2 pb-2">{details}</div>}
    </div>
  )
})


/** Altura do cabeçalho de seção (h-8.5), usada também pelo cabeçalho fixo. */
const HEADER_H = 34
/** Espaço antes e depois da lista (dentro do virtualizador, para as posições incluírem). */
const LIST_PAD = 6

/** Altura estimada de cada item da lista (a real é medida). */
const estimateItem = (item: QueueItem | undefined, jobs: Record<string, QueueJob>): number =>
  !item ? 34 : item.kind === 'header' ? HEADER_H : item.kind === 'empty' ? 28 : estimateHeight(jobs[item.id]?.status)

const itemKey = (item: QueueItem): string => (item.kind === 'job' ? item.id : `${item.kind}:${item.group}`)

/** Cabeçalho de uma seção (clicável para abrir/fechar), com a ação da seção à direita. */
function SectionHeader({ group, count, open, onToggle }: { group: QueueGroup; count: number; open: boolean; onToggle: () => void }) {
  const g = QUEUE_GROUPS.find((x) => x.id === group)!
  const removable = REMOVABLE[group]
  return (
    <div className="flex h-8.5 items-center gap-1 px-2.5">
      <button
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs font-semibold text-white/80 hover:bg-white/5 hover:text-white"
        onClick={onToggle}
        aria-expanded={open}
        title={open ? 'Recolher' : 'Expandir'}
      >
        <Icon name="chevronRight" size={13} className={`shrink-0 text-white/40 transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="truncate">{g.label}</span>
        <span className={`font-normal tabular-nums ${count > 0 ? g.cls : 'text-white/30'}`}>{count}</span>
      </button>
      {group === 'error' && count > 0 && (
        <button className={ui.ghost} onClick={() => void window.api.queue.retryFailed()} title="Recoloca todas as falhas na fila, cada uma na sua posição">
          Tentar todas
        </button>
      )}
      {removable && count > 0 && (
        <button
          className={`${ui.ghost} hover:bg-rose-500/15 hover:text-rose-300`}
          onClick={() => removeAll([removable.status], count, removable.what)}
          title={`Remove da fila todos os itens ${removable.what}`}
        >
          Remover todos
        </button>
      )}
      {group === 'done' && count > 0 && (
        <button className={ui.ghost} onClick={() => void window.api.queue.clearFinished()} title="Remove os concluídos da lista (os arquivos ficam)">
          Limpar
        </button>
      )}
    </div>
  )
}

export function QueuePanel() {
  const allOrder = useQueue((s) => s.order)
  const jobs = useQueue((s) => s.jobs)
  const state = useQueue((s) => s.state)
  // ordenação e seções abertas/fechadas — lembradas entre aberturas do app
  const [storedSort, setSort] = usePersistentState<QueueSort>('queue.sort', 'queue')
  const sort = normalizeSort(storedSort)
  const [override, setOverride] = usePersistentState<SectionOverride>('queue.sections', {})
  const allJobs = useMemo(() => allOrder.map((id) => jobs[id]).filter(Boolean), [allOrder, jobs])
  const counts = useMemo(() => countByGroup(allJobs), [allJobs])
  // seção que esvaziou volta ao padrão (fechada), mesmo que o usuário a tivesse aberto/fechado
  const prevCounts = useRef(counts)
  useEffect(() => {
    const next = resetEmptied(override, prevCounts.current, counts)
    prevCounts.current = counts
    if (next !== override) setOverride(next)
  }, [counts, override, setOverride])
  const items = useMemo(() => buildItems(allJobs, sort, override), [allJobs, sort, override])
  const toggle = (g: QueueGroup): void => setOverride({ ...override, [g]: !isOpen(override, g, counts[g]) })
  // velocidade somada dos downloads em andamento
  const speed = useMemo(() => allJobs.reduce((sum, j) => sum + (j.status === 'running' ? (j.progress?.speed ?? 0) : 0), 0), [allJobs])
  const countdown = useCountdown(state?.cooldownUntil ?? null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => estimateItem(items[i], jobs),
    overscan: 6,
    paddingStart: LIST_PAD,
    paddingEnd: LIST_PAD,
    getItemKey: (i) => itemKey(items[i])
  })
  const virtualItems = virtualizer.getVirtualItems() // também atualiza measurementsCache para as posições abaixo
  // cabeçalho fixo no topo: o da seção que está passando pelo topo da lista
  const headerIdx = useMemo(() => items.flatMap((it, i) => (it.kind === 'header' ? [i] : [])), [items])
  const sticky = stickyHeader(
    headerIdx.map((i) => ({ index: i, start: virtualizer.measurementsCache[i]?.start ?? 0 })),
    virtualizer.scrollOffset ?? 0,
    HEADER_H
  )
  const stickyItem = sticky ? items[sticky.index] : undefined

  const c = state?.counts
  const pending = c ? c.queued + c.running : 0
  const unfinished = c ? UNFINISHED.reduce((n, s) => n + c[s], 0) : 0

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2.5 border-b border-white/10 p-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] font-semibold">Fila</h2>
          {speed > 0 && <span className="text-[11px] text-white/45 tabular-nums">{formatBytes(speed)}/s</span>}
          <span className="flex-1" />
          {state && !state.paused && !state.cooldownUntil ? (
            <button className={ui.btn} onClick={() => void window.api.queue.pauseAll()}>
              <Icon name="pause" size={12} /> Pausar tudo
            </button>
          ) : (
            <button className={ui.primary} onClick={() => void window.api.queue.resumeAll()}>
              <Icon name="play" size={12} /> Retomar
            </button>
          )}
        </div>
        {state?.cooldownUntil && (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-200">
            O site limitou as requisições. Retomando em <b>{countdown}</b> (ou clique em retomar).
          </div>
        )}
        {state?.paused && pending > 0 && !state.cooldownUntil && <div className="text-xs text-amber-300/80">Fila pausada.</div>}
        <div className="flex items-center gap-2 text-xs">
          <select className={ui.field} value={sort} onChange={(e) => setSort(e.target.value as QueueSort)} aria-label="Ordenar dentro de cada seção">
            {QUEUE_SORTS.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
          <span className="flex-1" />
          <button
            className={`${ui.ghost} hover:bg-rose-500/15 hover:text-rose-300`}
            disabled={unfinished === 0}
            onClick={() => removeAll(UNFINISHED, unfinished, 'baixando, na fila, pausados e com erro')}
            title="Remove da fila tudo que ainda não terminou (os concluídos e os arquivos baixados ficam)"
          >
            <Icon name="trash" size={12} /> Esvaziar fila
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        {allOrder.length === 0 ? (
          <div className="p-3 text-xs text-white/40">Nenhum download na fila.</div>
        ) : (
          <>
          {sticky && stickyItem?.kind === 'header' && (
            <div className="sticky top-0 z-10 h-0">
              <div className="border-b border-white/10 bg-[#0e1116] shadow-md shadow-black/30" style={{ transform: `translateY(${sticky.offset}px)` }}>
                <SectionHeader
                  group={stickyItem.group}
                  count={stickyItem.count}
                  open={stickyItem.open}
                  onToggle={() => {
                    // recolher pelo cabeçalho fixo: volta a rolagem para a seção, senão o usuário cai noutra parte da lista
                    toggle(stickyItem.group)
                    virtualizer.scrollToIndex(sticky.index, { align: 'start' })
                  }}
                />
              </div>
            </div>
          )}
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualItems.map((v) => {
              const item = items[v.index]
              return (
                <div
                  key={v.key}
                  data-index={v.index}
                  ref={virtualizer.measureElement}
                  style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${v.start}px)` }}
                >
                  {item.kind === 'header' ? (
                    <SectionHeader group={item.group} count={item.count} open={item.open} onToggle={() => toggle(item.group)} />
                  ) : item.kind === 'empty' ? (
                    <div className="h-7 px-9 text-[11px] leading-7 text-white/30">Nada aqui.</div>
                  ) : (
                    <QueueRow id={item.id} />
                  )}
                </div>
              )
            })}
          </div>
          </>
        )}
      </div>
    </div>
  )
}
