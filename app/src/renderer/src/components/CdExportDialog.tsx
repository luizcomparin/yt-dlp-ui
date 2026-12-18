import { useEffect, useMemo, useState } from 'react'
import type { CdAudioMedia, CdExportItem, CdMp3Media, CdSourceTrack } from '@shared/ipc'
import { AUDIO_MEDIA, MP3_BITRATE_KBPS, MP3_MEDIA, planExport, type PlannedDisc } from '@shared/cdexport'
import { chosenTracks, effectiveBaseDir, useCd } from '@renderer/store/cdexport'
import { usePlaylist } from '@renderer/store/playlist'
import { formatBytes, formatDuration } from '@renderer/lib/format'

const btn = 'shrink-0 rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20 disabled:opacity-40'
const btnPrimary = 'shrink-0 rounded bg-sky-600 px-2 py-1 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-40'
const control = 'rounded border border-white/10 bg-[#1a1d23] px-2 py-1 text-xs outline-none focus:border-sky-500 disabled:opacity-50'
const section = 'space-y-1.5 rounded-md border border-white/10 p-2.5'
const sectionTitle = 'text-[11px] font-semibold tracking-wide text-white/50 uppercase'

type View = 'mp3' | 'audio'

const ITEM_STATUS: Record<CdExportItem['status'], string> = {
  queued: 'text-white/40',
  running: 'text-sky-300',
  done: 'text-emerald-300',
  error: 'text-rose-300',
  canceled: 'text-white/30'
}

/** Tela "CD / MP3" (F7): escolhe a origem, as faixas e as opções, mostra a divisão em discos e converte. */
export function CdExportDialog({ onClose }: { onClose: () => void }) {
  const s = useCd()
  const playlist = usePlaylist((st) => st.playlist)
  const [view, setView] = useState<View>('mp3')
  const [showHelp, setShowHelp] = useState(false)

  const running = !!s.exportState?.running
  const opts = s.options

  useEffect(() => {
    void useCd.getState().refreshState()
    // ao abrir com a origem "playlist": relê (a ordem e os downloads podem ter mudado desde a última vez)
    const cd = useCd.getState()
    if (!cd.loading && cd.source === 'playlist' && !cd.exportState?.running) void cd.loadPlaylist()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const chosen = useMemo(() => chosenTracks({ tracks: s.tracks, included: s.included }), [s.tracks, s.included])
  const cutSet = useMemo(() => new Set(Object.keys(s.cuts)), [s.cuts])
  const plans = useMemo(() => planExport(chosen, opts, cutSet), [chosen, opts, cutSet])
  const activeView: View | null = opts.mp3 && (view === 'mp3' || !opts.audio) ? 'mp3' : opts.audio ? 'audio' : null
  const plan = activeView ? plans[activeView] : null

  // disco de cada faixa e onde começa cada disco (para os separadores da lista)
  const discStart = useMemo(() => {
    const m = new Map<string, { n: number; disc: PlannedDisc }>()
    plan?.forEach((disc, i) => m.set(disc.keys[0], { n: i + 1, disc }))
    return m
  }, [plan])

  const itemsByTrack = useMemo(() => {
    const m = new Map<string, CdExportItem[]>()
    for (const it of s.exportState?.items ?? []) m.set(it.trackKey, [...(m.get(it.trackKey) ?? []), it])
    return m
  }, [s.exportState])

  const totalSeconds = chosen.reduce((a, t) => a + (t.durationSec ?? 0), 0)
  const baseDir = effectiveBaseDir(s)
  const canExport = !running && !s.loading && chosen.length > 0 && (opts.mp3 || opts.audio) && !!baseDir

  const pickFolder = async (): Promise<void> => {
    const dir = await window.api.dialog.pickFolder(s.source === 'folder' && s.sourceDir ? s.sourceDir : undefined)
    if (dir) void s.scanFolder(dir, s.recursive)
  }

  const pickBase = async (): Promise<void> => {
    const dir = await window.api.dialog.pickFolder(baseDir ?? undefined)
    if (dir) s.setBaseDir(dir)
  }

  const discLabel = (kind: View, n: number): string => `${kind === 'mp3' ? MP3_MEDIA[opts.mp3Media].prefix : 'CD'}${n}`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex h-full max-h-[900px] w-full max-w-6xl flex-col rounded-lg border border-white/10 bg-[#13161b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="CD / MP3"
      >
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <h2 className="text-sm font-semibold">CD / MP3</h2>
          <span className="text-xs text-white/40">converte cópias dos arquivos baixados para gravar CD. Os originais não são alterados.</span>
          <span className="flex-1" />
          <button className="text-lg leading-none text-white/50 hover:text-white" onClick={onClose} aria-label="Fechar">×</button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* ---------- opções ---------- */}
          <aside className="w-80 shrink-0 space-y-3 overflow-auto border-r border-white/10 p-3 text-xs">
            <div className={section}>
              <div className={sectionTitle}>Origem</div>
              <label className="flex items-center gap-2">
                <input type="radio" checked={s.source === 'playlist'} disabled={running} onChange={() => void s.loadPlaylist()} />
                <span className="truncate">Playlist carregada{playlist ? `: ${playlist.title}` : ' (nenhuma)'}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={s.source === 'folder'}
                  disabled={running}
                  onChange={() => {
                    s.useFolderSource()
                    void pickFolder()
                  }}
                />
                Uma pasta com arquivos de áudio
              </label>
              {s.source === 'folder' && (
                <div className="space-y-1.5 pl-5">
                  <div className="truncate text-white/60" title={s.sourceDir ?? ''}>{s.sourceDir ?? 'nenhuma pasta escolhida'}</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button className={s.sourceDir ? btn : btnPrimary} disabled={running} onClick={() => void pickFolder()}>
                      escolher pasta de músicas…
                    </button>
                    <button className={btn} disabled={running || !s.sourceDir} onClick={() => s.sourceDir && void s.scanFolder(s.sourceDir, s.recursive)}>reler</button>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={s.recursive}
                        disabled={running}
                        onChange={(e) => s.sourceDir && void s.scanFolder(s.sourceDir, e.target.checked)}
                      />
                      incluir subpastas
                    </label>
                  </div>
                </div>
              )}
              {s.source === 'playlist' && (
                <button className={btn} disabled={running || !playlist} onClick={() => void s.loadPlaylist()} title="Relê os arquivos baixados, na ordem atual da tabela">
                  atualizar da playlist
                </button>
              )}
            </div>

            <div className={section}>
              <div className={sectionTitle}>Tipo de CD</div>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={opts.mp3} disabled={running} onChange={(e) => s.setOptions({ mp3: e.target.checked })} />
                <span>
                  <b>CD de MP3</b> <span className="text-white/40">({MP3_BITRATE_KBPS} kbps CBR). Cabem várias horas, mas o aparelho precisa tocar MP3.</span>
                </span>
              </label>
              {opts.mp3 && (
                <select className={`${control} ml-5`} value={opts.mp3Media} disabled={running} onChange={(e) => s.setOptions({ mp3Media: e.target.value as CdMp3Media })}>
                  {Object.entries(MP3_MEDIA).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                </select>
              )}
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={opts.audio} disabled={running} onChange={(e) => s.setOptions({ audio: e.target.checked })} />
                <span>
                  <b>CD de áudio</b> <span className="text-white/40">(WAV + .cue, sem pausa entre faixas). Toca em qualquer aparelho; até 80 min e 99 faixas.</span>
                </span>
              </label>
              {opts.audio && (
                <select className={`${control} ml-5`} value={opts.audioMedia} disabled={running} onChange={(e) => s.setOptions({ audioMedia: e.target.value as CdAudioMedia })}>
                  {Object.entries(AUDIO_MEDIA).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                </select>
              )}
            </div>

            <div className={section}>
              <div className={sectionTitle}>Aparelho e som</div>
              <label className="flex items-start gap-2" title="Ligado: grava título/artista/álbum nas tags ID3 e CD-Text no .cue. Desligado: só o número da faixa.">
                <input type="checkbox" className="mt-0.5" checked={opts.showNames} disabled={running} onChange={(e) => s.setOptions({ showNames: e.target.checked })} />
                <span>O aparelho mostra o nome das músicas <span className="text-white/40">(tags ID3 e CD-Text)</span></span>
              </label>
              <label className="flex items-center gap-2">
                Capa no MP3:
                <select className={control} value={opts.cover} disabled={running || !opts.mp3} onChange={(e) => s.setOptions({ cover: e.target.value as 'small' | 'none' })}>
                  <option value="small">pequena (até 500 px)</option>
                  <option value="none">sem capa</option>
                </select>
              </label>
              <label className="flex items-start gap-2" title="loudnorm do ffmpeg em duas passagens (EBU R128, −14 LUFS). Deixa a conversão ~2× mais lenta.">
                <input type="checkbox" className="mt-0.5" checked={opts.normalize} disabled={running} onChange={(e) => s.setOptions({ normalize: e.target.checked })} />
                <span>Volume uniforme entre as faixas <span className="text-white/40">(mais lento)</span></span>
              </label>
            </div>

            <div className={section}>
              <div className={sectionTitle}>Saída</div>
              <label className="block space-y-1">
                <span className="text-white/60">Nome (pasta e álbum "nome CD1")</span>
                <input className={`${control} w-full`} value={s.name} disabled={running} onChange={(e) => s.setName(e.target.value)} />
              </label>
              <div className="truncate text-white/60" title={baseDir ?? ''}>Em: {baseDir ?? '—'}</div>
              <div className="flex gap-2">
                <button className={btn} disabled={running} onClick={() => void pickBase()}>escolher destino…</button>
                {s.baseDir && <button className={btn} disabled={running} onClick={() => s.setBaseDir(null)}>padrão</button>}
              </div>
            </div>

            <div className={section}>
              <button className="w-full text-left text-[11px] font-semibold tracking-wide text-white/50 uppercase" onClick={() => setShowHelp(!showHelp)}>
                {showHelp ? '▾' : '▸'} Como gravar
              </button>
              {showHelp && <BurnHelp />}
            </div>
          </aside>

          {/* ---------- faixas e discos ---------- */}
          <section className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2 text-xs">
              <span className="text-white/60">
                {chosen.length} de {s.tracks.length} faixas · {formatDuration(totalSeconds)}
              </span>
              {s.missing > 0 && <span className="text-amber-300/80" title="Faixas da playlist sem arquivo na pasta de destino">{s.missing} sem arquivo baixado</span>}
              {s.unreadable.length > 0 && (
                <span className="text-rose-300/80" title={s.unreadable.join('\n')}>{s.unreadable.length} arquivos ilegíveis</span>
              )}
              <button className={btn} disabled={running} onClick={() => s.setIncluded(s.tracks.map((t) => t.key), true)}>todas</button>
              <button className={btn} disabled={running} onClick={() => s.setIncluded(s.tracks.map((t) => t.key), false)}>nenhuma</button>
              {Object.keys(s.cuts).length > 0 && <button className={btn} disabled={running} onClick={s.clearCuts}>limpar cortes manuais</button>}
              <span className="flex-1" />
              {opts.mp3 && opts.audio && (
                <span className="flex items-center gap-1">
                  divisão:
                  {(['mp3', 'audio'] as const).map((v) => (
                    <button
                      key={v}
                      className={`rounded px-2 py-0.5 ${activeView === v ? 'bg-white/15 text-white' : 'text-white/50 hover:bg-white/5'}`}
                      onClick={() => setView(v)}
                    >
                      {v === 'mp3' ? 'MP3' : 'áudio'}
                    </button>
                  ))}
                </span>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-auto text-xs">
              {s.loading ? (
                <div className="p-8 text-center text-white/40">Lendo arquivos…</div>
              ) : s.error && !s.tracks.length ? (
                <div className="p-8 text-center text-rose-300">{s.error}</div>
              ) : !s.tracks.length ? (
                <div className="p-8 text-center text-white/40">
                  {s.source === 'playlist'
                    ? playlist
                      ? 'Nenhuma faixa desta playlist foi baixada na pasta de destino ainda.'
                      : 'Carregue uma playlist ou escolha uma pasta com arquivos de áudio.'
                    : s.sourceDir
                      ? 'Nenhum arquivo de áudio nesta pasta.'
                      : 'Clique em "escolher pasta de músicas…" (à esquerda) para ler os arquivos de uma pasta.'}
                </div>
              ) : (
                s.tracks.map((t, i) => {
                  const start = discStart.get(t.key)
                  return (
                    <div key={t.key}>
                      {start && activeView && <DiscHeader label={discLabel(activeView, start.n)} disc={start.disc} kind={activeView} />}
                      <TrackLine
                        t={t}
                        n={i + 1}
                        included={!!s.included[t.key]}
                        cut={!!s.cuts[t.key]}
                        canCut={!!plan && chosen[0]?.key !== t.key}
                        disabled={running}
                        items={itemsByTrack.get(t.key)}
                        onToggle={() => s.setIncluded([t.key], !s.included[t.key])}
                        onCut={() => s.toggleCut(t.key)}
                      />
                    </div>
                  )
                })
              )}
            </div>

            <Footer plans={plans} canExport={canExport} onClose={onClose} />
          </section>
        </div>
      </div>
    </div>
  )
}

function DiscHeader({ label, disc, kind }: { label: string; disc: PlannedDisc; kind: View }) {
  return (
    <div className={`sticky top-0 z-10 flex items-center gap-3 border-y border-white/10 px-4 py-1 font-medium ${disc.overflow ? 'bg-rose-950/80 text-rose-200' : 'bg-[#1b2029] text-sky-200'}`}>
      <span>{label}</span>
      <span className="font-normal text-white/50">
        {disc.keys.length} faixas · {formatDuration(disc.seconds)}
        {kind === 'mp3' && ` · ~${formatBytes(disc.bytes)}`}
      </span>
      {disc.overflow && <span className="font-normal">não cabe num disco (faixa longa demais)</span>}
    </div>
  )
}

function TrackLine(props: {
  t: CdSourceTrack
  n: number
  included: boolean
  cut: boolean
  canCut: boolean
  disabled: boolean
  items: CdExportItem[] | undefined
  onToggle: () => void
  onCut: () => void
}) {
  const { t, n, included, cut, canCut, disabled, items } = props
  return (
    <div className={`group flex items-center gap-3 border-b border-white/5 px-4 py-1.5 ${included ? '' : 'opacity-40'}`}>
      <input type="checkbox" checked={included} disabled={disabled} onChange={props.onToggle} />
      <span className="w-8 shrink-0 text-right text-white/30 tabular-nums">{n}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium" title={t.filePath}>{t.title}</div>
        <div className="flex items-center gap-2 truncate text-white/40">
          <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 text-emerald-300">✓ baixada</span>
          <span className="truncate">{t.artist ?? ''}</span>
          {t.hasCover && <span className="shrink-0 text-white/30">capa</span>}
        </div>
      </div>
      {items?.map((it) => (
        <span key={it.id} className={`shrink-0 tabular-nums ${ITEM_STATUS[it.status]}`} title={it.error ?? it.outPath}>
          {it.kind.toUpperCase()}{' '}
          {it.status === 'running' ? `${Math.round(it.percent)}%` : it.status === 'done' ? '✓' : it.status === 'error' ? 'erro' : it.status === 'canceled' ? '—' : '…'}
        </span>
      ))}
      <span className="w-14 shrink-0 text-right text-white/50 tabular-nums">{formatDuration(t.durationSec)}</span>
      <button
        className={`w-28 shrink-0 rounded px-1.5 py-0.5 text-[11px] ${cut ? 'bg-sky-500/20 text-sky-200' : 'text-white/40 opacity-0 group-hover:opacity-100 hover:bg-white/10'} disabled:hidden`}
        disabled={disabled || !included || (!canCut && !cut)}
        onClick={props.onCut}
        title="Começar um disco novo nesta faixa"
      >
        {cut ? '✂ disco novo aqui' : '✂ novo disco aqui'}
      </button>
    </div>
  )
}

function Footer({ plans, canExport, onClose }: { plans: ReturnType<typeof planExport>; canExport: boolean; onClose: () => void }) {
  const exportState = useCd((st) => st.exportState)
  const error = useCd((st) => st.error)
  const start = useCd((st) => st.startExport)
  const cancel = useCd((st) => st.cancelExport)
  const items = exportState?.items ?? []
  const done = items.filter((it) => it.status === 'done').length
  const failed = items.filter((it) => it.status === 'error')
  const finished = items.filter((it) => it.status !== 'queued' && it.status !== 'running').length
  const runningPct = items.reduce((a, it) => a + (it.status === 'running' ? it.percent / 100 : 0), 0)
  const pct = items.length ? ((finished + runningPct) / items.length) * 100 : 0
  const sizeOf = (p: PlannedDisc[] | null): number => p?.reduce((a, d) => a + d.bytes, 0) ?? 0

  return (
    <div className="space-y-2 border-t border-white/10 px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        {plans.mp3 && (
          <span>
            <b>MP3:</b> {plans.mp3.length} {plans.mp3.length === 1 ? 'disco' : 'discos'} <span className="text-white/40">(~{formatBytes(sizeOf(plans.mp3))})</span>
          </span>
        )}
        {plans.audio && (
          <span>
            <b>Áudio:</b> {plans.audio.length} {plans.audio.length === 1 ? 'disco' : 'discos'} <span className="text-white/40">(~{formatBytes(sizeOf(plans.audio))} em WAV)</span>
          </span>
        )}
        {!plans.mp3 && !plans.audio && <span className="text-amber-300/80">Escolha pelo menos um tipo de CD.</span>}
        <span className="flex-1" />
        {error && <span className="max-w-md truncate text-rose-300" title={error}>{error}</span>}
        {exportState?.running ? (
          <button className={`${btn} hover:bg-rose-500/30`} onClick={() => void cancel()}>cancelar</button>
        ) : (
          <>
            <button className={btn} onClick={onClose}>fechar</button>
            <button
              className="rounded-md bg-sky-600 px-4 py-1.5 font-medium hover:bg-sky-500 disabled:opacity-40"
              disabled={!canExport}
              onClick={() => void start()}
            >
              Converter e exportar
            </button>
          </>
        )}
      </div>

      {exportState && items.length > 0 && (
        <div className="space-y-1">
          <div className="h-1.5 overflow-hidden rounded bg-white/10">
            <div className={`h-full ${failed.length ? 'bg-amber-400' : 'bg-sky-500'} transition-[width]`} style={{ width: `${pct}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-white/60">
            <span>
              {exportState.running ? 'Convertendo' : exportState.canceled ? 'Cancelado' : 'Concluído'}: {done} de {items.length} arquivos
            </span>
            {failed.length > 0 && <span className="text-rose-300" title={failed.map((f) => `${f.title}: ${f.error}`).join('\n\n')}>{failed.length} com erro</span>}
            {exportState.cueFiles.length > 0 && <span>{exportState.cueFiles.length} .cue gerados</span>}
            <span className="min-w-0 flex-1 truncate text-white/40" title={exportState.outDir ?? ''}>{exportState.outDir}</span>
            {exportState.outDir && (
              <button className={btn} onClick={() => void window.api.shell.openPath(exportState.outDir!)}>abrir pasta</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function BurnHelp() {
  return (
    <div className="space-y-2 text-white/70">
      <p>O app prepara as pastas; a gravação é feita por programas que já existem.</p>
      <p>
        <b>CD/DVD de MP3:</b> coloque o disco virgem, abra a pasta <code>MP3\CD1</code> e arraste os arquivos para a unidade de CD no Explorador de
        Arquivos (escolha "Com um CD/DVD player"). Grave um disco por pasta.
      </p>
      <p>
        <b>CD de áudio:</b> no ImgBurn, "Gravar arquivo de imagem no disco" e abra o <code>CDn.cue</code> da pasta <code>Audio\CDn</code> (já traz os
        nomes em CD-Text). No CDBurnerXP, "Disco de áudio" → importar o .cue. Ou no Windows Media Player, aba Gravar, modo "CD de áudio", arrastando os
        WAV.
      </p>
      <p>
        <b>Mídia:</b> CD-R é o mais compatível. CD-RW serve para testar, mas alguns aparelhos antigos não leem. Grave um disco de teste antes de
        gravar todos.
      </p>
    </div>
  )
}
