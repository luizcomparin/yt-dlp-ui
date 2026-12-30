import { useMemo, useState } from 'react'
import { AVAILABILITY_FILTERS, CUSTOM_SORT_ID, CUSTOM_SORT_LABEL, isUnavailable, matchesAvailability, numberPrefix, SORT_PRESETS, type AvailabilityFilter } from '@shared/tracks'
import { isHeld, folderState, playlistIdOf, usePlaylist } from '@renderer/store/playlist'
import { LoadIssues } from './LoadIssues'
import { mediaDefaultsOf, useMediaDefaults, useSettings } from '@renderer/store/settings'
import { AUDIO_PREF_LABEL, choiceKind, mediaKey, parseRule, planDownload, ruleChoice, ruleLabel, toEnqueue, VIDEO_QUALITIES } from '@shared/media'
import { changeFormats, useQueue } from '@renderer/store/queue'
import { useErrorVideoIds, useOrderedTracks, useSelectionSummary, useVisibleTracks, writeCurrentM3u } from '@renderer/store/useVisibleTracks'
import { formatBytes, formatDuration } from '@renderer/lib/format'
import { useDelayed } from '@renderer/lib/useDelayed'
import { TrackTable } from './TrackTable'
import { Spinner } from './Spinner'
import { ReplaceDialog } from './ReplaceDialog'
import { Icon, Segmented, ui } from './ui'

/** Filtros de disponibilidade como abas. `always` = aparece mesmo sem faixas. */
const FILTER_TABS: Array<{ id: AvailabilityFilter; label: string; title: string; always?: boolean }> = [
  { id: 'available', label: 'Disponíveis', title: 'Só as faixas que podem ser baixadas', always: true },
  { id: 'all', label: 'Todas', title: 'Todas as faixas da lista', always: true },
  { id: 'needs-replacement', label: 'Precisam trocar', title: 'Privadas, removidas, bloqueadas e restritas sem formatos, ainda não substituídas', always: true },
  { id: 'replaced', label: 'Substituídas', title: 'Faixas trocadas por outro vídeo' },
  { id: 'errors', label: 'Erros', title: 'Faixas cujo download falhou' }
]

/** Texto bruto do yt-dlp (erro original e avisos), recolhido para não poluir a tela. */
function TechDetails({ details }: { details: string[] }) {
  if (!details.length) return null
  return (
    <details className="mt-2 text-xs text-white/50">
      <summary className="cursor-pointer select-none hover:text-white/70">detalhes técnicos ({details.length})</summary>
      <div className="mt-1 max-h-40 space-y-1 overflow-auto whitespace-pre-wrap break-words rounded bg-black/20 p-2 font-mono text-[11px] select-text">
        {details.map((d, i) => (
          <div key={i}>{d}</div>
        ))}
      </div>
    </details>
  )
}

/** Valor do item "voltar ao padrão" no select de formato da seleção (não é uma regra: limpa a escolha). */
const RESET_CHOICE = 'reset'

export function PlaylistView() {
  const playlist = usePlaylist((s) => s.playlist)
  const order = usePlaylist((s) => s.order)
  const tracks = usePlaylist((s) => s.tracks)
  const status = usePlaylist((s) => s.status)
  const enrich = usePlaylist((s) => s.enrich)
  const warnings = usePlaylist((s) => s.warnings)
  const hasIssues = usePlaylist((s) => s.failed.length > 0 || s.pending.some((p) => isHeld(s, p)))
  const details = usePlaylist((s) => s.details)
  // indicadores só depois de ~300 ms: restaurar do cache é instantâneo e não deve piscar nada
  const showSpinner = useDelayed(usePlaylist((s) => !!s.loadingUrl))
  const showSkeleton = useDelayed(status === 'listing')
  const sources = usePlaylist((s) => s.sources)
  const loadingUrl = usePlaylist((s) => s.loadingUrl)
  const pendingCount = usePlaylist((s) => s.pending.filter((p) => !isHeld(s, p)).length)
  const sortId = usePlaylist((s) => s.sortId)
  const hasCustomOrder = usePlaylist((s) => !!s.customOrder)
  const filterText = usePlaylist((s) => s.filterText)
  const availabilityFilter = usePlaylist((s) => s.availabilityFilter)
  const removedCount = usePlaylist((s) => Object.keys(s.removed).length)
  const { refreshAll, cancel, clear, restoreRemoved, setSort, setFilterText, setAvailabilityFilter, setSelected, invertSelection } = usePlaylist.getState()

  const archived = usePlaylist((s) => s.archived)
  const formats = usePlaylist((s) => s.formats)
  const replacing = usePlaylist((s) => s.replacing)
  const setReplacing = usePlaylist((s) => s.setReplacing)
  const fileKeys = usePlaylist((s) => s.fileKeys)
  const ordered = useOrderedTracks()
  const visible = useVisibleTracks(ordered)
  // posição de cada linha na ordem escolhida (independe dos filtros): coluna #, numeração e mover faixa
  const positions = useMemo(() => new Map(ordered.map((t, i) => [t.rowId, i + 1])), [ordered])
  const errorVideoIds = useErrorVideoIds()
  const selection = useSelectionSummary()
  const defaults = useMediaDefaults()
  const overrides = usePlaylist((s) => s.formatOverride)
  /** Chave das marcas da linha: o vídeo efetivo (substituto, se houver) no tipo que a linha vai baixar. */
  const keyOf = (t: (typeof tracks)[string]): string => mediaKey(choiceKind(t, defaults, overrides[t.rowId]), t.videoId)
  const [notice, setNotice] = useState<string | null>(null)

  const stats = useMemo(() => {
    let unavailable = 0
    let pending = 0
    let downloaded = 0
    let sameName = 0
    let otherFormat = 0
    const marks = { archived, formats, fileKeys, formatOverride: overrides }
    const byFilter = Object.fromEntries(AVAILABILITY_FILTERS.map((f) => [f.id, 0])) as Record<AvailabilityFilter, number>
    for (const id of order) {
      const t = tracks[id]
      if (!t) continue
      if (isUnavailable(t.availability)) unavailable++
      if (t.availability === 'pending') pending++
      const inFolder = folderState(t, marks)
      if (inFolder === 'downloaded') downloaded++
      else if (inFolder === 'other-format') otherFormat++
      else if (inFolder === 'same-name') sameName++
      for (const f of AVAILABILITY_FILTERS) if (matchesAvailability(t, f.id, errorVideoIds)) byFilter[f.id]++
    }
    return { unavailable, pending, downloaded, sameName, otherFormat, byFilter }
  }, [order, tracks, archived, formats, fileKeys, errorVideoIds, defaults, overrides])

  // selecionadas que ainda NÃO estão na fila (pendentes/concluídas) nem baixadas no formato pedido.
  // Contam também: erros (re-tentados no lugar) e itens que esperam na fila em outro formato (atualizados no lugar)
  const queueJobs = useQueue((s) => s.jobs)
  const queueByVideo = useQueue((s) => s.byVideo)
  const outputDir = useSettings((s) => s.settings?.outputDir)
  const selectedMap = usePlaylist((s) => s.selected)
  // `batch` = as que viram arquivo NOVO no próximo "Baixar selecionadas" (base da numeração por lote);
  // as com erro, as que só mudam de formato na fila e as já baixadas em outro formato mantêm o nome que já tinham
  const { newToDownload, batch } = useMemo(() => {
    let keepName = 0
    const marks = { archived, formats, fileKeys, formatOverride: overrides }
    const batch: string[] = []
    for (const t of visible) {
      if (!selectedMap[t.rowId] || isUnavailable(t.availability)) continue
      const inFolder = folderState(t, marks)
      if (inFolder === 'downloaded') continue
      const jid = queueByVideo[keyOf(t)]
      const j = jid ? queueJobs[jid] : undefined
      if (j && j.outputDir === outputDir) {
        if (j.status === 'error') keepName++
        else if (j.status === 'queued' || j.status === 'paused') {
          const plan = planDownload(t, defaults, overrides[t.rowId])
          if (j.format !== plan.format || j.container !== plan.container) keepName++
        } else if (j.status !== 'running' && inFolder === 'other-format') keepName++
        continue
      }
      if (inFolder === 'other-format') keepName++
      else batch.push(t.rowId)
    }
    return { newToDownload: batch.length + keepName, batch }
  }, [visible, selectedMap, archived, formats, fileKeys, queueByVideo, queueJobs, outputDir, defaults, overrides])

  // numeração dos arquivos ("Numerar arquivos"): mesmo número na prévia do título e no download
  const numberFiles = useSettings((s) => !!s.settings?.numberFiles)
  const numberMode = useSettings((s) => s.settings?.numberMode ?? 'batch')
  const numbering = useMemo((): Map<string, { number: number; total: number }> => {
    if (numberMode === 'position') return new Map(ordered.map((t, i) => [t.rowId, { number: i + 1, total: ordered.length }]))
    return new Map(batch.map((id, i) => [id, { number: i + 1, total: batch.length }]))
  }, [numberMode, ordered, batch])
  const numberLabels = useMemo(
    () => (numberFiles ? new Map([...numbering].map(([id, n]) => [id, numberPrefix(n.number, n.total)])) : null),
    [numberFiles, numbering]
  )

  /** Enfileira as selecionadas na ordem visível (= ordem escolhida, R4). */
  const enqueueSelected = async (): Promise<void> => {
    const st = usePlaylist.getState()
    const { selected, formatOverride } = st
    const d = mediaDefaultsOf(useSettings.getState().settings)
    const items = visible
      .filter((t) => selected[t.rowId] && !isUnavailable(t.availability))
      .map((t) => ({
        videoId: t.videoId, url: t.url, title: t.title, playlistId: playlistIdOf(st, t.rowId),
        download: toEnqueue(planDownload(t, d, formatOverride[t.rowId])),
        // fora de `numbering` (lote): já na fila/baixadas/re-tentativas, que não geram arquivo novo
        number: numbering.get(t.rowId)?.number, numberTotal: numbering.get(t.rowId)?.total
      }))
    if (!items.length) return
    const r = await window.api.queue.add(items)
    setNotice(
      `${r.added} faixas adicionadas à fila` + (r.retried ? `, ${r.retried} com erro re-tentadas no lugar` : '') + (r.updated ? `, ${r.updated} com o formato atualizado` : '') + (r.skippedDuplicates ? ` (${r.skippedDuplicates} já estavam na fila)` : '') +
        (visible.length < order.length ? '. Faixas ocultas pelos filtros não foram incluídas.' : '.')
    )
    setTimeout(() => setNotice(null), 6000)
  }

  /** Sincronizar (R9): seleciona só as visíveis que ainda não foram baixadas no formato pedido. */
  const selectNotDownloaded = (): void => {
    const ids = visible.map((t) => t.rowId)
    setSelected(ids, false)
    const s = usePlaylist.getState()
    setSelected(ids.filter((id) => s.tracks[id] && ['none', 'other-format'].includes(folderState(s.tracks[id], s))), true)
  }

  /** Aplica a mesma regra de formato às selecionadas (todas, não só as visíveis); vazio volta ao padrão. */
  /** A partir de quantas faixas "Excluir" pede confirmação (abaixo disso, "restaurar" no cabeçalho desfaz). */
  const CONFIRM_REMOVE_FROM = 10

  const removeSelected = (): void => {
    const st = usePlaylist.getState()
    const ids = Object.keys(st.selected).filter((id) => st.selected[id] && st.tracks[id])
    if (!ids.length) return
    const visibleSet = new Set(visibleIds)
    const hidden = ids.filter((id) => !visibleSet.has(id)).length
    if (
      ids.length >= CONFIRM_REMOVE_FROM &&
      !confirm(
        `Excluir ${ids.length} faixas da lista?${hidden ? ` (${hidden} delas estão escondidas pelos filtros ou pela busca)` : ''}\n\nOs arquivos baixados e a fila não mudam, e dá para restaurar pelo cabeçalho da lista.`
      )
    )
      return
    st.removeTracks(ids)
    setNotice(`${ids.length} ${ids.length === 1 ? 'faixa excluída' : 'faixas excluídas'} da lista. Para desfazer, use "restaurar" no cabeçalho.`)
  }

  const applyFormat = async (choice: string): Promise<void> => {
    const st = usePlaylist.getState()
    const ids = Object.keys(st.selected).filter((id) => st.selected[id] && st.tracks[id])
    if (!ids.length) return
    const updated = await changeFormats(ids, choice === RESET_CHOICE ? null : choice)
    const queueNote = updated ? ` ${updated} ${updated === 1 ? 'item da fila atualizado' : 'itens da fila atualizados'}.` : ''
    const rule = parseRule(choice)
    if (!rule) {
      setNotice(`${ids.length} ${ids.length === 1 ? 'faixa voltou' : 'faixas voltaram'} ao formato padrão.${queueNote}`)
    } else {
      const d = mediaDefaultsOf(useSettings.getState().settings)
      const plans = ids.map((id) => planDownload(st.tracks[id], d, choice))
      const below = plans.filter((p) => p.missingQuality).length
      const unknown = plans.filter((p) => p.needsVideoInfo).length
      setNotice(
        `${ruleLabel(rule)}: aplicado a ${ids.length} ${ids.length === 1 ? 'faixa' : 'faixas'}.${queueNote}` +
          (below ? ` ${below} não ${below === 1 ? 'tem' : 'têm'} ${rule.kind === 'video' ? `${rule.quality}p` : 'essa qualidade'} e ${below === 1 ? 'vai' : 'vão'} baixar a melhor abaixo (em âmbar na coluna Formato).` : '') +
          (unknown ? ` ${unknown} ainda sem detalhes de vídeo: a qualidade exata aparece depois de buscar os detalhes.` : '')
      )
    }
    setTimeout(() => setNotice(null), 8000)
  }

  const makeM3u = async (): Promise<void> => {
    const r = await writeCurrentM3u()
    if (!r) return
    setNotice(
      r.path
        ? `M3U com ${r.written} faixas salvo${r.missing ? ` (${r.missing} ainda não baixadas ficaram de fora)` : ''}${r.dated ? `; datas de ${r.dated} arquivos ajustadas na ordem` : ''}: ${r.path}`
        : 'Nenhuma faixa da lista foi encontrada na pasta ainda.'
    )
    setTimeout(() => setNotice(null), 8000)
  }

  if (status === 'idle' && hasIssues) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-lg border border-white/10 bg-white/3 p-4">
          <LoadIssues />
          <TechDetails details={details} />
        </div>
      </div>
    )
  }

  if (status === 'idle') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <Icon name="link" size={28} className="text-white/15" />
        <div className="text-sm text-white/60">Cole o link de uma playlist ou vídeo e clique em Carregar.</div>
        <div className="text-xs text-white/35">Cada link carregado é somado à lista.</div>
      </div>
    )
  }

  const busy = !!loadingUrl
  const multi = sources.length > 1
  const loadingSource = sources.find((x) => x.url === loadingUrl)
  const sortNeedsDate = sortId === 'newest' || sortId === 'oldest'
  const visibleIds = visible.map((t) => t.rowId)
  // filtros principais sempre visíveis; os outros só quando têm faixas (ou estão ativos)
  const filterOptions = FILTER_TABS.filter((f) => f.always || stats.byFilter[f.id] > 0 || availabilityFilter === f.id).map((f) => ({
    value: f.id,
    title: f.title,
    label: (
      <>
        {f.label}
        <span className={`font-normal ${f.id === 'errors' ? 'text-rose-300/80' : 'text-white/35'}`}>{stats.byFilter[f.id]}</span>
      </>
    )
  }))

  return (
    <div className="@container flex h-full flex-col">
      {/* cabeçalho da playlist */}
      <div className="border-b border-white/10 px-4 pt-3 pb-2.5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold">
              {multi ? `${sources.length} links na lista` : (playlist?.title ?? (status === 'listing' ? 'Carregando…' : '—'))}
            </div>
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2.5 text-[11px] text-white/45">
              {!multi && playlist?.channel && <span className="truncate">{playlist.channel}</span>}
              <span>{order.length} faixas</span>
              {stats.downloaded > 0 && <span className="text-emerald-400">{stats.downloaded} {stats.downloaded === 1 ? 'baixada' : 'baixadas'}</span>}
              {stats.otherFormat > 0 && <span title="Já baixadas em um formato diferente do escolhido agora">{stats.otherFormat} em outro formato</span>}
              {stats.sameName > 0 && <span className="text-amber-300/90">{stats.sameName} já na pasta</span>}
              {stats.unavailable > 0 && <span className="text-amber-400">{stats.unavailable} {stats.unavailable === 1 ? 'indisponível' : 'indisponíveis'}</span>}
              {stats.byFilter.replaced > 0 && <span className="text-blue-300">{stats.byFilter.replaced} substituídas</span>}
              {removedCount > 0 && (
                <span>
                  {removedCount} {removedCount === 1 ? 'excluída' : 'excluídas'} ·{' '}
                  <button className="text-blue-400 hover:underline" onClick={restoreRemoved} title="Traz de volta as faixas excluídas da lista">
                    restaurar
                  </button>
                </span>
              )}
              {(showSpinner || status === 'listing' || (enrich && status === 'enriching') || pendingCount > 0) && (
                <span className="flex min-w-0 items-center gap-1.5 text-blue-300">
                  {showSpinner && <Spinner />}
                  <span className="truncate">
                    {status === 'listing' && (multi && loadingSource?.playlist ? `listando ${loadingSource.playlist.title}…` : 'listando…')}
                    {enrich && status === 'enriching' && `buscando detalhes ${enrich.done}/${enrich.total}`}
                    {pendingCount > 0 && ` · ${pendingCount} ${pendingCount === 1 ? 'link aguardando' : 'links aguardando'}`}
                  </span>
                </span>
              )}
            </div>
          </div>
          {busy ? (
            <button className={ui.ghost} onClick={() => void cancel()} title="Para o carregamento (e os links que estavam aguardando)">
              <Icon name="x" /> Parar
            </button>
          ) : (
            <button className={ui.ghost} onClick={refreshAll} title="Ignora o cache e busca todos os detalhes de novo (todos os links da lista)">
              <Icon name="retry" /> Atualizar tudo
            </button>
          )}
          <button className={ui.ghost} onClick={() => void clear()} title="Tira todos os links e faixas da lista (os arquivos baixados e a fila não mudam)">
            <Icon name="trash" /> Limpar lista
          </button>
        </div>
        {enrich && status === 'enriching' && (
          <div className="mt-2 h-0.5 overflow-hidden rounded bg-white/10">
            <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${(enrich.done / Math.max(1, enrich.total)) * 100}%` }} />
          </div>
        )}
        {hasIssues && <div className="mt-2"><LoadIssues /></div>}
        {warnings.map((w, i) => (
          <div key={i} className="mt-1 text-xs text-amber-300/80">⚠ {w}</div>
        ))}
        <TechDetails details={details} />
      </div>

      {/* barra de ferramentas: busca, ordenação, filtros */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2 text-xs">
        <div className="flex w-48 items-center gap-2 rounded-md border border-white/10 bg-[#0f1318] px-2.5 py-1.5 focus-within:border-blue-500/70">
          <Icon name="search" size={13} className="text-white/35" />
          <input
            className="min-w-0 flex-1 bg-transparent text-xs text-white/90 outline-none placeholder:text-white/30"
            placeholder="Buscar título ou canal"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-1.5">
          <span className="text-white/45">Ordenar</span>
          <select
            className={ui.field}
            value={sortId}
            onChange={(e) => setSort(e.target.value)}
            title="Também é a ordem de download. Para mover uma faixa, clique no número da posição (#) e digite a nova posição."
          >
            {SORT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
            {(hasCustomOrder || sortId === CUSTOM_SORT_ID) && <option value={CUSTOM_SORT_ID}>{CUSTOM_SORT_LABEL}</option>}
          </select>
        </label>
        <span className="flex-1" />
        <Segmented value={availabilityFilter} options={filterOptions} onChange={(v) => setAvailabilityFilter(v)} />
        {sortNeedsDate && stats.pending > 0 && (
          <span className="w-full text-[11px] text-amber-300/70" title="A data de publicação chega com o enriquecimento">
            {stats.pending} faixas ainda sem data (no fim da lista)
          </span>
        )}
      </div>

      <TrackTable tracks={visible} positions={positions} total={ordered.length} numberLabels={numberLabels} loading={showSkeleton} />

      {replacing && <ReplaceDialog rowId={replacing} onClose={() => setReplacing(null)} />}

      {notice && <div className="border-t border-white/10 bg-emerald-500/6 px-4 py-1.5 text-xs text-emerald-300/90">{notice}</div>}

      {/* barra de seleção */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-white/10 px-4 py-2.5 text-xs">
        <div className="leading-tight whitespace-nowrap">
          <div className="font-semibold">
            {selection.count} {selection.count === 1 ? 'selecionada' : 'selecionadas'}
            {visible.length !== order.length && <span className="font-normal text-white/35"> · {visible.length} visíveis</span>}
          </div>
          <div className="text-[11px] text-white/45 tabular-nums">
            {formatDuration(selection.duration)} · {selection.sizeIsEstimate ? '~' : ''}
            {formatBytes(selection.size)}
          </div>
        </div>
        <div className="flex items-center rounded-md border border-white/10 px-1 py-0.5">
          <span className="px-1.5 text-[11px] text-white/35">Marcar</span>
          <button className={ui.ghost} onClick={() => setSelected(visibleIds, true)} title="Marca todas as faixas visíveis">visíveis</button>
          <button className={ui.ghost} onClick={() => setSelected(visibleIds, false)} title="Desmarca todas as faixas visíveis">nenhuma</button>
          <button className={ui.ghost} onClick={selectNotDownloaded} title="Seleciona as visíveis que ainda não estão na pasta (sincronizar)">
            só não baixadas
          </button>
          <button className={ui.ghost} onClick={() => invertSelection(visibleIds)}>inverter</button>
        </div>
        <select
          className={`${ui.field} w-28`}
          value=""
          disabled={selection.count === 0}
          onChange={(e) => void applyFormat(e.target.value)}
          title="Aplica o mesmo formato a todas as selecionadas. Vídeos sem a qualidade escolhida baixam a melhor abaixo."
        >
          <option value="" disabled hidden>Formato…</option>
          <optgroup label="Áudio">
            {(['best', 'opus', 'm4a'] as const).map((pref) => (
              <option key={pref} value={ruleChoice({ kind: 'audio', pref })}>{AUDIO_PREF_LABEL[pref]}</option>
            ))}
          </optgroup>
          <optgroup label="Vídeo">
            {VIDEO_QUALITIES.map((q) => (
              <option key={q.value} value={ruleChoice({ kind: 'video', quality: q.value })}>
                {q.value === 'best' ? 'melhor qualidade' : `até ${q.label}`}
              </option>
            ))}
          </optgroup>
          <option value={RESET_CHOICE}>voltar ao padrão</option>
        </select>
        <button
          className={`${ui.ghost} hover:bg-rose-500/15 hover:text-rose-300`}
          disabled={selection.count === 0}
          onClick={removeSelected}
          title="Exclui as selecionadas da lista (os arquivos baixados e a fila não mudam; dá para restaurar no cabeçalho)"
        >
          <Icon name="trash" /> Excluir
        </button>
        <span className="flex-1" />
        <button className={ui.ghost} onClick={() => void makeM3u()} title="Gera/atualiza a playlist .m3u8 na pasta de destino, na ordem exibida">
          <Icon name="playlist" /> M3U
        </button>
        <button
          className={`${ui.primary} px-4 py-2 text-[13px]`}
          disabled={newToDownload === 0}
          onClick={() => void enqueueSelected()}
          title={
            selection.count > 0 && newToDownload === 0
              ? 'As selecionadas já estão na fila ou já foram baixadas neste formato'
              : 'Adiciona à fila as selecionadas que ainda não estão nela, na ordem exibida (erros são re-tentados na mesma posição)'
          }
        >
          <Icon name="download" />
          Baixar selecionadas ({newToDownload})
        </button>
      </div>
    </div>
  )
}
