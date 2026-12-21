import { useEffect, useMemo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Track } from '@shared/ipc'
import { isUnavailable } from '@shared/tracks'
import { usePlaylist } from '@renderer/store/playlist'
import { readNumber, scrollKey, writeNumber } from '@renderer/store/session'
import { CHECKBOX, COLS, TrackRow } from './TrackRow'

const ROW_HEIGHT = 54
/** Linhas de skeleton com a lista vazia (1º link carregando); com faixas, só uma no fim. */
const SKELETON_EMPTY = 6

/** Linha "fantasma" com as mesmas colunas de uma faixa, enquanto o link é listado. */
function SkeletonRow() {
  return (
    <div className="flex h-full items-center gap-3 border-b border-white/6 px-4" aria-hidden>
      <span className={COLS.check} />
      <span className={COLS.index} />
      <span className={`skeleton h-8 ${COLS.thumb} shrink-0`} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="skeleton h-3 w-3/5" />
        <div className="skeleton h-2.5 w-1/4" />
      </div>
      <span className={`${COLS.state} shrink-0`}><span className="skeleton block h-3 w-16" /></span>
      <span className={`${COLS.date} shrink-0`}><span className="skeleton ml-auto block h-3 w-14" /></span>
      <span className={`${COLS.duration} shrink-0`}><span className="skeleton ml-auto block h-3 w-9" /></span>
      <span className={`${COLS.format} shrink-0`}><span className="skeleton block h-3 w-16" /></span>
      <span className={`${COLS.size} shrink-0`}><span className="skeleton ml-auto block h-3 w-12" /></span>
      <span className={COLS.action} />
    </div>
  )
}

/** Tabela virtualizada: só as linhas visíveis (+ margem) existem no DOM, mesmo com milhares de faixas. */
interface Props {
  tracks: Track[]
  /** Posição de cada linha na ordem escolhida (coluna #). */
  positions: ReadonlyMap<string, number>
  total: number
  /** Prévia do prefixo de numeração por linha ("007"); null = "Numerar arquivos" desligado. */
  numberLabels: ReadonlyMap<string, string> | null
  /** Link sendo listado: mostra linha(s) de skeleton no fim. */
  loading?: boolean
}

export function TrackTable({ tracks, positions, total, numberLabels, loading = false }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const visibleIds = useMemo(() => tracks.map((t) => t.rowId), [tracks])
  const selectable = useMemo(() => tracks.filter((t) => !isUnavailable(t.availability)).map((t) => t.rowId), [tracks])
  const allChecked = usePlaylist((s) => selectable.length > 0 && selectable.every((id) => s.selected[id]))
  const someChecked = usePlaylist((s) => selectable.some((id) => s.selected[id]))
  const setSelected = usePlaylist((s) => s.setSelected)

  const skeletons = loading ? (tracks.length ? 1 : SKELETON_EMPTY) : 0
  const virtualizer = useVirtualizer({
    count: tracks.length + skeletons,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    getItemKey: (i) => (i < tracks.length ? tracks[i].rowId : `skeleton-${i - tracks.length}`)
  })

  // reabrir "de onde parou": restaura a rolagem uma vez por lista (chave = 1º link), quando as faixas aparecem
  const url = usePlaylist((s) => s.sources[0]?.url ?? '')
  const restoredFor = useRef<string | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!url || !tracks.length || restoredFor.current === url || !scrollRef.current) return
    restoredFor.current = url
    const top = readNumber(scrollKey(url))
    if (top) scrollRef.current.scrollTop = top
  }, [url, tracks.length])
  const onScroll = (): void => {
    if (!url || restoredFor.current !== url) return // não grava antes de restaurar
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      if (scrollRef.current) writeNumber(scrollKey(url), scrollRef.current.scrollTop)
    }, 300)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-2 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
        <span className={`${COLS.check} flex items-center`}>
          <input
            type="checkbox"
            className={CHECKBOX}
            checked={allChecked}
            ref={(el) => {
              if (el) el.indeterminate = !allChecked && someChecked
            }}
            onChange={(e) => setSelected(selectable, e.target.checked)}
            aria-label="Selecionar todas as visíveis"
            title="Selecionar todas as visíveis"
          />
        </span>
        <span className={`${COLS.index} text-right`} title="Posição na ordem escolhida. Clique no número de uma faixa para movê-la.">#</span>
        <span className={COLS.thumb} />
        <span className="flex-1">Título</span>
        <span className={COLS.state}>Estado</span>
        <span className={`${COLS.date} text-right`}>Publicado</span>
        <span className={`${COLS.duration} text-right`}>Duração</span>
        <span className={COLS.format}>Formato</span>
        <span className={`${COLS.size} text-right`}>Tamanho</span>
        <span className={COLS.action} />
      </div>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto">
        {tracks.length === 0 && !loading ? (
          <div className="p-6 text-center text-xs text-white/40">Nenhuma faixa corresponde aos filtros.</div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => (
              <div
                key={v.key}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW_HEIGHT, transform: `translateY(${v.start}px)` }}
              >
                {v.index >= tracks.length ? (
                  <SkeletonRow />
                ) : (
                  <TrackRow
                    rowId={tracks[v.index].rowId}
                    visibleIds={visibleIds}
                    position={positions.get(tracks[v.index].rowId) ?? 0}
                    total={total}
                    numberLabel={numberLabels?.get(tracks[v.index].rowId)}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
