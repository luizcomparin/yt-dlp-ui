import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { CdAudioMedia, CdExportItem, CdMp3Media, CdSourceTrack } from '@shared/ipc'
import { AUDIO_MEDIA, MP3_BITRATE_KBPS, MP3_MEDIA, planExport, type PlannedDisc } from '@shared/cdexport'
import { chosenTracks, effectiveBaseDir, useCd } from '@renderer/store/cdexport'
import { usePlaylist } from '@renderer/store/playlist'
import { formatBytes, formatDuration } from '@renderer/lib/format'
import { Icon, ui } from './ui'

/** Bloco numerado do painel de opções. */
function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-2.5 border-b border-white/10 px-4 py-4">
      <div className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white/8 text-[10px] font-semibold text-white/70">{n}</span>
        <span className="text-[13px] font-semibold">{title}</span>
        {hint && <span className="text-[11px] text-white/40">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

/** Opção em cartão (rádio ou checkbox), destacada quando escolhida. */
function OptionCard({ active, disabled, onClick, control, title, children }: {
  active: boolean
  disabled?: boolean
  onClick(): void
  control: ReactNode
  title: ReactNode
  children?: ReactNode
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 text-xs ${active ? 'border-blue-500/60 bg-blue-500/8' : 'border-white/10 bg-white/2 hover:border-white/20'} ${disabled ? 'opacity-60' : 'cursor-pointer'}`}
      onClick={() => !disabled && onClick()}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0">{control}</span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-white/90">{title}</div>
          {children}
        </div>
      </div>
    </div>
  )
}

/** Bolinha de rádio desenhada (o clique é tratado pelo cartão). */
const Radio = ({ on }: { on: boolean }) => (
  <span className={`flex size-3.5 items-center justify-center rounded-full border ${on ? 'border-blue-400' : 'border-white/30'}`}>
    {on && <span className="size-1.5 rounded-full bg-blue-400" />}
  </span>
)

const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p

type View = 'mp3' | 'audio'

const ITEM_STATUS: Record<CdExportItem['status'], string> = {
  queued: 'text-white/40',
  running: 'text-blue-300',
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

  const nameOf = (t: CdSourceTrack): string => baseName(t.filePath)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex h-full max-h-[900px] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12161c] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Gravar CD"
      >
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <Icon name="disc" size={16} className="text-blue-400" />
          <h2 className="text-[15px] font-semibold">Gravar CD</h2>
          <span className="truncate text-xs text-white/45">Converte cópias dos arquivos baixados. Os originais não são alterados.</span>
          <span className="flex-1" />
          <button className={ui.ghost} onClick={onClose} aria-label="Fechar"><Icon name="x" size={16} /></button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* ---------- opções ---------- */}
          <aside className="w-[19rem] shrink-0 overflow-auto border-r border-white/10 text-xs">
            <Step n={1} title="Origem">
              <OptionCard
                active={s.source === 'playlist'}
                disabled={running}
                onClick={() => void s.loadPlaylist()}
                control={<Radio on={s.source === 'playlist'} />}
                title="Playlist carregada"
              >
                <div className="truncate text-[11px] text-white/45">{playlist ? playlist.title : 'nenhuma carregada'}</div>
              </OptionCard>
              {s.source === 'playlist' && (
                <button className={`${ui.ghost} -mt-1`} disabled={running || !playlist} onClick={() => void s.loadPlaylist()} title="Relê os arquivos baixados, na ordem atual da tabela">
                  <Icon name="retry" size={12} /> Atualizar da playlist
                </button>
              )}
              <OptionCard
                active={s.source === 'folder'}
                disabled={running}
                onClick={() => {
                  if (s.source === 'folder') return
                  s.useFolderSource()
                  void pickFolder()
                }}
                control={<Radio on={s.source === 'folder'} />}
                title="Uma pasta com arquivos de áudio"
              >
                <div className="truncate text-[11px] text-white/45" title={s.sourceDir ?? ''}>{s.sourceDir ?? 'Nenhuma pasta escolhida'}</div>
                {s.source === 'folder' && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button className={s.sourceDir ? ui.btn : ui.primary} disabled={running} onClick={() => void pickFolder()}>Escolher pasta…</button>
                    <button className={ui.btn} disabled={running || !s.sourceDir} onClick={() => s.sourceDir && void s.scanFolder(s.sourceDir, s.recursive)}>Reler</button>
                    <label className="flex items-center gap-1.5 text-white/70">
                      <input
                        type="checkbox"
                        checked={s.recursive}
                        disabled={running}
                        onChange={(e) => s.sourceDir && void s.scanFolder(s.sourceDir, e.target.checked)}
                      />
                      subpastas
                    </label>
                  </div>
                )}
              </OptionCard>
            </Step>

            <Step n={2} title="Tipo de CD" hint="pode marcar os dois">
              <OptionCard
                active={opts.mp3}
                disabled={running}
                onClick={() => s.setOptions({ mp3: !opts.mp3 })}
                control={<input type="checkbox" checked={opts.mp3} disabled={running} readOnly className="pointer-events-none" />}
                title={<>CD de MP3 <span className="font-normal text-white/45">· {MP3_BITRATE_KBPS} kbps</span></>}
              >
                <p className="mt-0.5 text-[11px] leading-snug text-white/50">Cabem várias horas, mas o aparelho precisa tocar MP3.</p>
                {opts.mp3 && (
                  <label className="mt-2 flex items-center gap-2 text-[11px] text-white/50" onClick={(e) => e.stopPropagation()}>
                    Mídia
                    <select className={ui.field} value={opts.mp3Media} disabled={running} onChange={(e) => s.setOptions({ mp3Media: e.target.value as CdMp3Media })}>
                      {Object.entries(MP3_MEDIA).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                    </select>
                  </label>
                )}
              </OptionCard>
              <OptionCard
                active={opts.audio}
                disabled={running}
                onClick={() => s.setOptions({ audio: !opts.audio })}
                control={<input type="checkbox" checked={opts.audio} disabled={running} readOnly className="pointer-events-none" />}
                title={<>CD de áudio <span className="font-normal text-white/45">· WAV + .cue</span></>}
              >
                <p className="mt-0.5 text-[11px] leading-snug text-white/50">Toca em qualquer aparelho, sem pausa entre faixas. Até 80 min e 99 faixas.</p>
                {opts.audio && (
                  <label className="mt-2 flex items-center gap-2 text-[11px] text-white/50" onClick={(e) => e.stopPropagation()}>
                    Mídia
                    <select className={ui.field} value={opts.audioMedia} disabled={running} onChange={(e) => s.setOptions({ audioMedia: e.target.value as CdAudioMedia })}>
                      {Object.entries(AUDIO_MEDIA).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                    </select>
                  </label>
                )}
              </OptionCard>
            </Step>

            <Step n={3} title="Aparelho e som">
              <label className="flex items-start gap-2.5" title="Ligado: grava título/artista/álbum nas tags ID3 e CD-Text no .cue. Desligado: só o número da faixa.">
                <input type="checkbox" className="mt-0.5" checked={opts.showNames} disabled={running} onChange={(e) => s.setOptions({ showNames: e.target.checked })} />
                <span>
                  <span className="text-white/90">Mostrar o nome das músicas no aparelho</span>
                  <span className={`block ${ui.help}`}>Grava tags ID3 e CD-Text.</span>
                </span>
              </label>
              <label className="flex items-center gap-2 pl-6 text-white/70">
                Capa no MP3
                <select className={ui.field} value={opts.cover} disabled={running || !opts.mp3} onChange={(e) => s.setOptions({ cover: e.target.value as 'small' | 'none' })}>
                  <option value="small">Pequena (até 500 px)</option>
                  <option value="none">Sem capa</option>
                </select>
              </label>
              <label className="flex items-start gap-2.5" title="loudnorm do ffmpeg em duas passagens (EBU R128, −14 LUFS). Deixa a conversão ~2× mais lenta.">
                <input type="checkbox" className="mt-0.5" checked={opts.normalize} disabled={running} onChange={(e) => s.setOptions({ normalize: e.target.checked })} />
                <span>
                  <span className="text-white/90">Volume uniforme entre as faixas</span>
                  <span className={`block ${ui.help}`}>Deixa a conversão mais lenta.</span>
                </span>
              </label>
            </Step>

            <Step n={4} title="Saída">
              <label className="block space-y-1">
                <span className={ui.help}>{'Nome do álbum e da pasta ("nome CD1")'}</span>
                <input className={`${ui.field} w-full`} value={s.name} disabled={running} onChange={(e) => s.setName(e.target.value)} />
              </label>
              <div className="flex items-center gap-2 rounded-md border border-white/10 bg-white/3 px-2.5 py-2">
                <Icon name="folder" className="text-white/45" />
                <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-white/55" title={baseDir ?? ''}>{baseDir ?? '—'}</span>
                {s.baseDir && <button className="shrink-0 text-white/45 hover:text-white" disabled={running} onClick={() => s.setBaseDir(null)}>padrão</button>}
                <button className="shrink-0 font-medium text-blue-400 hover:text-blue-300" disabled={running} onClick={() => void pickBase()}>alterar</button>
              </div>
            </Step>

            <div className="px-4 py-4">
              <button className="flex w-full items-center gap-2 text-left text-[13px] font-semibold" onClick={() => setShowHelp(!showHelp)}>
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white/8 text-[10px] text-white/70">?</span>
                Como gravar
                <Icon name="chevronRight" className={`ml-auto text-white/40 transition-transform ${showHelp ? 'rotate-90' : ''}`} />
              </button>
              {showHelp && <div className="mt-2.5"><BurnHelp /></div>}
            </div>
          </aside>

          {/* ---------- faixas e discos ---------- */}
          <section className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-white/10 px-5 py-3 text-xs">
              <span className="font-semibold">{chosen.length} de {s.tracks.length} faixas prontas</span>
              <span className="text-white/45 tabular-nums">{formatDuration(totalSeconds)}</span>
              {s.missing > 0 && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300" title="Faixas da playlist sem arquivo na pasta de destino">
                  {s.missing} sem arquivo baixado
                </span>
              )}
              {s.unreadable.length > 0 && (
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[11px] text-rose-300" title={s.unreadable.join('\n')}>{s.unreadable.length} arquivos ilegíveis</span>
              )}
              <span className="flex-1" />
              {opts.mp3 && opts.audio && (
                <div className="flex rounded-md border border-white/10 p-0.5">
                  {(['mp3', 'audio'] as const).map((v) => (
                    <button
                      key={v}
                      className={`rounded px-2 py-0.5 text-[11px] ${activeView === v ? 'bg-white/12 font-semibold text-white' : 'text-white/55 hover:text-white'}`}
                      onClick={() => setView(v)}
                      title="Qual divisão em discos mostrar na lista"
                    >
                      Discos {v === 'mp3' ? 'MP3' : 'de áudio'}
                    </button>
                  ))}
                </div>
              )}
              {Object.keys(s.cuts).length > 0 && <button className={ui.ghost} disabled={running} onClick={s.clearCuts}>Limpar cortes</button>}
              <button className={ui.ghost} disabled={running} onClick={() => s.setIncluded(s.tracks.map((t) => t.key), true)}>Marcar todas</button>
              <button className={ui.ghost} disabled={running} onClick={() => s.setIncluded(s.tracks.map((t) => t.key), false)}>Nenhuma</button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto px-3 py-2 text-xs">
              {s.loading ? (
                <div className="p-8 text-center text-white/40">Lendo arquivos…</div>
              ) : s.error && !s.tracks.length ? (
                <div className="p-8 text-center text-rose-300">{s.error}</div>
              ) : !s.tracks.length ? (
                <div className="flex flex-col items-center gap-2 p-10 text-center">
                  <Icon name="disc" size={28} className="text-white/15" />
                  <div className="text-white/50">
                    {s.source === 'playlist'
                      ? playlist
                        ? 'Nenhuma faixa desta playlist foi baixada na pasta de destino ainda.'
                        : 'Carregue uma playlist ou escolha uma pasta com arquivos de áudio.'
                      : s.sourceDir
                        ? 'Nenhum arquivo de áudio nesta pasta.'
                        : 'Escolha uma pasta com arquivos de áudio (à esquerda).'}
                  </div>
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
                        fileName={nameOf(t)}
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
              {s.source === 'playlist' && s.missing > 0 && !s.loading && (
                <div className="mx-1 mt-3 rounded-lg border border-dashed border-white/12 px-4 py-3 text-white/55">
                  {s.missing === 1 ? '1 faixa da playlist ainda não está' : `${s.missing} faixas da playlist ainda não estão`} na pasta de destino. Baixe pela lista principal e
                  clique em "Atualizar da playlist".
                </div>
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
    <div className={`sticky top-0 z-10 mt-1 flex items-center gap-3 rounded-md px-3 py-1.5 text-[11px] font-semibold ${disc.overflow ? 'bg-rose-950/90 text-rose-200' : 'bg-[#1a2130] text-blue-200'}`}>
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
  fileName: string
  included: boolean
  cut: boolean
  canCut: boolean
  disabled: boolean
  items: CdExportItem[] | undefined
  onToggle: () => void
  onCut: () => void
}) {
  const { t, n, fileName, included, cut, canCut, disabled, items } = props
  return (
    <div className="group flex items-center gap-3 rounded-md px-2 py-2 hover:bg-white/3">
      <input type="checkbox" checked={included} disabled={disabled} onChange={props.onToggle} />
      <span className={`w-6 shrink-0 text-right tabular-nums ${included ? 'text-white/45' : 'text-white/25'}`}>{String(n).padStart(2, '0')}</span>
      <div className={`min-w-0 flex-1 ${included ? '' : 'opacity-45'}`}>
        <div className="truncate font-semibold" title={t.filePath}>
          {t.title}
          {t.artist && <span className="font-normal text-white/40"> · {t.artist}</span>}
        </div>
        <div className="truncate font-mono text-[10px] text-white/40" title={t.filePath}>
          {fileName}
          {t.hasCover && <span className="font-sans"> · capa</span>}
        </div>
      </div>
      <button
        className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] ${cut ? 'bg-blue-500/20 text-blue-200' : 'text-white/45 opacity-0 group-hover:opacity-100 hover:bg-white/10'} disabled:hidden`}
        disabled={disabled || !included || (!canCut && !cut)}
        onClick={props.onCut}
        title="Começar um disco novo nesta faixa"
      >
        ✂ {cut ? 'disco novo aqui' : 'novo disco aqui'}
      </button>
      <span className="w-24 shrink-0 text-right text-[11px]">
        {items?.length ? (
          items.map((it) => (
            <span key={it.id} className={`ml-1.5 tabular-nums ${ITEM_STATUS[it.status]}`} title={it.error ?? it.outPath}>
              {it.kind.toUpperCase()}{' '}
              {it.status === 'running' ? `${Math.round(it.percent)}%` : it.status === 'done' ? '✓' : it.status === 'error' ? 'erro' : it.status === 'canceled' ? '—' : '…'}
            </span>
          ))
        ) : included ? (
          <span className="text-emerald-400">pronta</span>
        ) : (
          <span className="text-white/30">fora do CD</span>
        )}
      </span>
      <span className={`w-12 shrink-0 text-right font-semibold tabular-nums ${included ? '' : 'text-white/35'}`}>{formatDuration(t.durationSec)}</span>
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

  const options = useCd((st) => st.options)
  // ocupação: total convertido / capacidade dos discos planejados
  const summary = (kind: View, p: PlannedDisc[]): { text: ReactNode; pct: number } => {
    const discs = `${p.length} ${p.length === 1 ? 'disco' : 'discos'}`
    if (kind === 'mp3') {
      const cap = MP3_MEDIA[options.mp3Media].maxBytes * Math.max(1, p.length)
      return { text: <>{discs} · {formatBytes(sizeOf(p))} de {formatBytes(cap)}</>, pct: (sizeOf(p) / cap) * 100 }
    }
    const secs = p.reduce((a, d) => a + d.seconds, 0)
    const cap = AUDIO_MEDIA[options.audioMedia].maxSeconds * Math.max(1, p.length)
    return { text: <>{discs} · {formatDuration(secs)} de {formatDuration(cap)}</>, pct: (secs / cap) * 100 }
  }

  return (
    <div className="space-y-2.5 border-t border-white/10 px-5 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {(['mp3', 'audio'] as const).map((kind) => {
          const p = plans[kind]
          if (!p) return null
          const sum = summary(kind, p)
          return (
            <div key={kind} className="min-w-40 space-y-1">
              <div>
                <b>{kind === 'mp3' ? 'MP3' : 'Áudio'}:</b> <span className="text-white/60">{sum.text}</span>
              </div>
              <div className="h-1 w-48 overflow-hidden rounded bg-white/10">
                <div className="h-full bg-blue-500" style={{ width: `${Math.min(100, sum.pct)}%` }} />
              </div>
            </div>
          )
        })}
        {!plans.mp3 && !plans.audio && <span className="text-amber-300/80">Escolha pelo menos um tipo de CD.</span>}
        <span className="flex-1" />
        {error && <span className="max-w-md truncate text-rose-300" title={error}>{error}</span>}
        {exportState?.running ? (
          <button className={`${ui.btn} hover:border-rose-500/40 hover:text-rose-200`} onClick={() => void cancel()}>Cancelar</button>
        ) : (
          <>
            <button className={ui.ghost} onClick={onClose}>Fechar</button>
            <button className={`${ui.primary} px-5 py-2 text-[13px]`} disabled={!canExport} onClick={() => void start()}>
              Converter e exportar
            </button>
          </>
        )}
      </div>

      {exportState && items.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-white/10 bg-white/2 p-2.5">
          <div className="h-1.5 overflow-hidden rounded bg-white/10">
            <div className={`h-full ${failed.length ? 'bg-amber-400' : 'bg-blue-500'} transition-[width]`} style={{ width: `${pct}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-white/60">
            <span>
              {exportState.running ? 'Convertendo' : exportState.canceled ? 'Cancelado' : 'Concluído'}: {done} de {items.length} arquivos
            </span>
            {failed.length > 0 && <span className="text-rose-300" title={failed.map((f) => `${f.title}: ${f.error}`).join('\n\n')}>{failed.length} com erro</span>}
            {exportState.cueFiles.length > 0 && <span>{exportState.cueFiles.length} .cue gerados</span>}
            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-white/40" title={exportState.outDir ?? ''}>{exportState.outDir}</span>
            {exportState.outDir && (
              <button className={ui.btn} onClick={() => void window.api.shell.openPath(exportState.outDir!)}>
                <Icon name="folder" size={12} /> Abrir pasta
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function BurnHelp() {
  return (
    <div className="space-y-2 text-[11px] leading-relaxed text-white/65">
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
