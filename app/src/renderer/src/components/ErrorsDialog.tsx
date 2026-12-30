import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ErrorEntry, Track } from '@shared/ipc'
import { csvDate, toCsv } from '@shared/csv'
import { isUnavailable } from '@shared/tracks'
import { kindLabel, useErrors } from '@renderer/store/errors'
import { usePlaylist } from '@renderer/store/playlist'
import { useQueue } from '@renderer/store/queue'
import { copyText } from '@renderer/lib/clipboard'
import { Icon, ui } from './ui'

type Tab = 'downloads' | 'playlist'

/** Categorias da tela (agrupam os tipos do classifyError). */
type Category = 'block' | 'unavailable' | 'restricted' | 'network' | 'other'

const CATEGORY: Record<Category, { label: string; cls: string; tip: string }> = {
  block: {
    label: 'Bloqueio',
    cls: 'bg-rose-500/15 text-rose-300',
    tip: 'O site recusou o pedido. Espere alguns minutos e tente de novo com a proteção "Seguro", ou configure cookies em Configurações › Rede e proteção.'
  },
  unavailable: {
    label: 'Indisponível',
    cls: 'bg-amber-500/15 text-amber-300',
    tip: 'O vídeo não pode ser baixado (privado, removido ou bloqueado). Troque por outro vídeo com "substituir" na lista ou na fila.'
  },
  restricted: {
    label: 'Restrito',
    cls: 'bg-violet-500/15 text-violet-300',
    tip: 'O vídeo precisa de uma conta com acesso (privado, idade, membros ou Premium). Configure cookies em Configurações › Rede e proteção.'
  },
  network: {
    label: 'Rede',
    cls: 'bg-blue-500/15 text-blue-300',
    tip: 'Falha de conexão. Confira a internet e tente de novo.'
  },
  other: {
    label: 'Outro',
    cls: 'bg-white/10 text-white/65',
    tip: 'Veja a mensagem e o comando abaixo. Se continuar, atualize o yt-dlp em Configurações › Dependências.'
  }
}
const CATEGORY_ORDER: Category[] = ['block', 'unavailable', 'restricted', 'network', 'other']

/** Categoria pelo tipo; erros antigos registrados como "unknown" ainda são reconhecidos pela mensagem (403/429/bot). */
function categoryOf(kind: string, message = ''): Category {
  if (kind === 'unknown' && /HTTP Error (403|429)|not a bot|Too Many Requests/i.test(message)) return 'block'
  switch (kind) {
    case 'rate-limit':
    case 'forbidden':
      return 'block'
    case 'private':
    case 'deleted':
    case 'unavailable':
    case 'geo':
    case 'live':
      return 'unavailable'
    case 'age':
    case 'members':
    case 'premium':
    case 'login':
    case 'restricted':
      return 'restricted'
    case 'network':
      return 'network'
    default:
      return 'other'
  }
}

const AVAIL_LABEL: Record<string, string> = {
  private: 'privado',
  deleted: 'removido',
  unavailable: 'indisponível',
  restricted: 'restrito'
}

const norm = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** "03:41" se for hoje; senão "21/12 03:41". */
function shortTime(ms: number): string {
  const d = new Date(ms)
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${time}`
}

function longTime(ms: number): string {
  const d = new Date(ms)
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? `Hoje, ${time}` : `${d.toLocaleDateString('pt-BR')}, ${time}`
}

const Badge = ({ cat, children }: { cat: Category; children?: ReactNode }) => (
  <span className={`shrink-0 rounded px-1.5 py-px text-[10px] font-semibold ${CATEGORY[cat].cls}`}>{children ?? CATEGORY[cat].label}</span>
)

/** Tela de erros (fase 5): falhas de download (log permanente) e faixas indisponíveis da playlist atual. */
export function ErrorsDialog({ onClose }: { onClose: () => void }) {
  const entries = useErrors((s) => s.entries)
  const markSeen = useErrors((s) => s.markSeen)
  const failedJobs = useQueue((s) => s.state?.counts.error ?? 0)
  const playlist = usePlaylist((s) => s.playlist)
  const tracks = usePlaylist((s) => s.tracks)
  const order = usePlaylist((s) => s.order)

  const [tab, setTab] = useState<Tab>('downloads')
  const [cat, setCat] = useState<Category | ''>('')
  const [availKind, setAvailKind] = useState('')
  const [text, setText] = useState('')
  const [showAttempts, setShowAttempts] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    markSeen()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [markSeen, onClose])

  const flash = (msg: string): void => {
    setNotice(msg)
    setTimeout(() => setNotice(null), 5000)
  }

  // ---------- aba 1: falhas de download ----------
  const visibleEntries = useMemo(() => entries.filter((e) => showAttempts || e.final), [entries, showAttempts])
  const catCounts = useMemo(() => {
    const m: Record<Category, number> = { block: 0, unavailable: 0, restricted: 0, network: 0, other: 0 }
    for (const e of visibleEntries) m[categoryOf(e.kind, e.message)]++
    return m
  }, [visibleEntries])
  const downloadRows = useMemo(() => {
    const q = norm(text.trim())
    return visibleEntries.filter((e) => (!cat || categoryOf(e.kind, e.message) === cat) && (!q || norm(`${e.title} ${e.message} ${e.url}`).includes(q)))
  }, [visibleEntries, cat, text])

  // ---------- aba 2: indisponíveis na playlist ----------
  const allUnavailable = useMemo(
    () => order.map((id) => tracks[id]).filter((t): t is Track => !!t && (isUnavailable(t.availability) || t.availability === 'restricted')),
    [order, tracks]
  )
  const playlistRows = useMemo(() => {
    const q = norm(text.trim())
    return allUnavailable.filter((t) => (!availKind || t.availability === availKind) && (!q || norm(`${t.title} ${t.availabilityReason ?? ''}`).includes(q)))
  }, [allUnavailable, availKind, text])

  const exportCsv = async (): Promise<void> => {
    const stamp = csvDate(Date.now()).replace(/[: ]/g, '-')
    let csv: string
    let name: string
    if (tab === 'downloads') {
      csv = toCsv(
        ['data', 'titulo', 'url', 'tipo', 'motivo', 'tentativa', 'final', 'mensagem', 'comando'],
        downloadRows.map((e) => [csvDate(e.createdAt), e.title, e.url, kindLabel(e.kind), e.reason, e.attempt, e.final ? 'sim' : 'não', e.message, e.command])
      )
      name = `erros-download-${stamp}.csv`
    } else {
      csv = toCsv(
        ['posicao', 'titulo', 'url', 'canal', 'status', 'motivo'],
        playlistRows.map((t) => [t.index, t.title, t.url, t.channel, AVAIL_LABEL[t.availability] ?? t.availability, t.availabilityReason])
      )
      name = `indisponiveis-${(playlist?.title ?? 'playlist').replace(/[\\/:*?"<>|]/g, '_')}-${stamp}.csv`
    }
    const path = await window.api.dialog.saveText(name, csv, 'CSV', ['csv'])
    if (path) flash(`Exportado: ${path}`)
  }

  const copy = async (value: string, msg: string): Promise<void> => {
    await copyText(value)
    flash(msg)
  }

  const copyUrls = async (): Promise<void> => {
    const urls = tab === 'downloads' ? [...new Set(downloadRows.map((e) => e.url))] : playlistRows.map((t) => t.url)
    await copy(urls.join('\n'), `${urls.length} URLs copiadas.`)
  }

  const retryFailed = async (): Promise<void> => {
    const n = await window.api.queue.retryFailed()
    flash(n ? `${n} downloads recolocados na fila.` : 'Nenhum download com erro na fila.')
  }

  const rows = tab === 'downloads' ? downloadRows.length : playlistRows.length
  // item aberto no painel da direita (o primeiro, se nenhum foi clicado ou o clicado sumiu pelos filtros)
  const current: ErrorEntry | Track | null =
    tab === 'downloads'
      ? (downloadRows.find((e) => String(e.id) === selected) ?? downloadRows[0] ?? null)
      : (playlistRows.find((t) => t.rowId === selected) ?? playlistRows[0] ?? null)

  const finalCount = entries.filter((e) => e.final).length
  const chip = (active: boolean): string =>
    `rounded-full border px-2.5 py-0.5 text-[11px] ${active ? 'border-white/20 bg-white/10 font-semibold text-white' : 'border-white/10 text-white/60 hover:bg-white/5 hover:text-white'}`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex h-full max-h-[820px] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12161c] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Erros"
      >
        {/* cabeçalho */}
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <h2 className="text-[15px] font-semibold">Erros</h2>
          <div className="flex rounded-md border border-white/10 p-0.5 text-[11px]">
            {(['downloads', 'playlist'] as const).map((t) => (
              <button
                key={t}
                className={`rounded px-2.5 py-1 ${tab === t ? 'bg-white/12 font-semibold text-white' : 'text-white/55 hover:text-white'}`}
                onClick={() => {
                  setTab(t)
                  setSelected(null)
                }}
              >
                {t === 'downloads' ? 'Falhas de download' : 'Indisponíveis na playlist'}{' '}
                <span className="font-normal text-white/40">{t === 'downloads' ? finalCount : allUnavailable.length}</span>
              </button>
            ))}
          </div>
          <span className="flex-1" />
          {notice && <span className="max-w-xs truncate text-xs text-emerald-300/90" title={notice}>{notice}</span>}
          <button className={ui.ghost} disabled={!rows} onClick={() => void copyUrls()}>Copiar URLs</button>
          <button className={ui.ghost} disabled={!rows} onClick={() => void exportCsv()}>Exportar CSV</button>
          {tab === 'downloads' && (
            <button className={ui.primary} disabled={!failedJobs} onClick={() => void retryFailed()} title="Recoloca na fila todos os downloads que estão com erro">
              <Icon name="retry" size={12} /> Tentar de novo todos{failedJobs > 0 && ` (${failedJobs})`}
            </button>
          )}
          <button className={ui.ghost} onClick={onClose} aria-label="Fechar"><Icon name="x" size={16} /></button>
        </div>

        {/* busca + categorias */}
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-5 py-3">
          <div className="flex w-64 items-center gap-2 rounded-md border border-white/10 bg-[#0f1318] px-2.5 py-1.5 focus-within:border-blue-500/70">
            <Icon name="search" size={13} className="text-white/35" />
            <input
              className="min-w-0 flex-1 bg-transparent text-xs text-white/90 outline-none placeholder:text-white/30"
              placeholder={tab === 'downloads' ? 'Buscar título, URL ou mensagem' : 'Buscar título ou motivo'}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          {tab === 'downloads' ? (
            <>
              <button className={chip(cat === '')} onClick={() => setCat('')}>
                Todos <span className="font-normal text-white/40">{visibleEntries.length}</span>
              </button>
              {CATEGORY_ORDER.filter((c) => catCounts[c] > 0 || cat === c).map((c) => (
                <button key={c} className={chip(cat === c)} onClick={() => setCat(c)}>
                  {CATEGORY[c].label} <span className="font-normal text-white/40">{catCounts[c]}</span>
                </button>
              ))}
            </>
          ) : (
            <>
              <button className={chip(availKind === '')} onClick={() => setAvailKind('')}>
                Todas <span className="font-normal text-white/40">{allUnavailable.length}</span>
              </button>
              {['private', 'deleted', 'unavailable', 'restricted'].map((k) => {
                const n = allUnavailable.filter((t) => t.availability === k).length
                if (!n && availKind !== k) return null
                return (
                  <button key={k} className={chip(availKind === k)} onClick={() => setAvailKind(k)}>
                    <span className="capitalize">{AVAIL_LABEL[k]}</span> <span className="font-normal text-white/40">{n}</span>
                  </button>
                )
              })}
            </>
          )}
        </div>

        <div className="flex min-h-0 flex-1">
          {/* lista */}
          <div className="flex w-[22rem] shrink-0 flex-col border-r border-white/10">
            <div className="min-h-0 flex-1 space-y-0.5 overflow-auto p-2 text-xs">
              {rows === 0 ? (
                <div className="p-6 text-center text-white/40">
                  {tab === 'downloads'
                    ? entries.length ? 'Nenhuma falha com esses filtros.' : 'Nenhuma falha de download registrada.'
                    : playlist ? 'Nenhuma faixa indisponível na lista.' : 'Carregue uma playlist para ver as faixas indisponíveis.'}
                </div>
              ) : tab === 'downloads' ? (
                downloadRows.slice(0, 1000).map((e) => (
                  <ListItem
                    key={e.id}
                    active={current === e}
                    onClick={() => setSelected(String(e.id))}
                    badge={<Badge cat={categoryOf(e.kind, e.message)} />}
                    title={e.title}
                    time={shortTime(e.createdAt)}
                    line={e.message || e.reason}
                    dim={!e.final}
                  />
                ))
              ) : (
                playlistRows.map((t) => (
                  <ListItem
                    key={t.rowId}
                    active={current === t}
                    onClick={() => setSelected(t.rowId)}
                    badge={<Badge cat={t.availability === 'restricted' ? 'restricted' : 'unavailable'}>{AVAIL_LABEL[t.availability]}</Badge>}
                    title={t.title === t.videoId ? `(sem título) ${t.videoId}` : t.title}
                    time={`#${t.index}`}
                    line={t.availabilityReason ?? t.url}
                  />
                ))
              )}
              {tab === 'downloads' && downloadRows.length > 1000 && (
                <div className="p-3 text-center text-white/40">Mostrando 1000 de {downloadRows.length}. Use os filtros ou exporte o CSV.</div>
              )}
            </div>
            {tab === 'downloads' && (
              <div className="flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-white/10 px-3 py-2 text-[11px] text-white/55">
                <label className="mr-auto flex items-center gap-1.5" title="Inclui falhas que foram tentadas de novo e bloqueios temporários">
                  <input type="checkbox" checked={showAttempts} onChange={(e) => setShowAttempts(e.target.checked)} />
                  tentativas intermediárias
                </label>
                <button className={ui.ghost} onClick={() => void window.api.shell.openLogs()} title="Pasta com os arquivos errors-AAAAMMDD.jsonl">
                  Logs
                </button>
                <button
                  className={`${ui.ghost} hover:text-rose-300`}
                  disabled={!entries.length}
                  onClick={() => {
                    if (confirm('Apagar todo o histórico de erros da tela? (os arquivos .jsonl são mantidos)')) void window.api.errors.clear()
                  }}
                >
                  Limpar histórico
                </button>
              </div>
            )}
          </div>

          {/* detalhes */}
          <div className="min-w-0 flex-1 overflow-auto px-6 py-5 text-xs">
            {!current ? null : 'kind' in current ? (
              <DownloadDetails e={current} onCopy={(v, m) => void copy(v, m)} />
            ) : (
              <TrackDetails
                t={current}
                onCopy={(v, m) => void copy(v, m)}
                onReplace={() => {
                  usePlaylist.getState().setReplacing(current.rowId)
                  onClose()
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function ListItem(props: { active: boolean; onClick(): void; badge: ReactNode; title: string; time: string; line: string; dim?: boolean }) {
  return (
    <button
      className={`block w-full rounded-lg border px-3 py-2 text-left ${props.active ? 'border-white/15 bg-white/6' : 'border-transparent hover:bg-white/3'} ${props.dim ? 'opacity-60' : ''}`}
      onClick={props.onClick}
    >
      <div className="flex items-center gap-2">
        {props.badge}
        <span className="min-w-0 flex-1 truncate font-semibold" title={props.title}>{props.title}</span>
        <span className="shrink-0 text-[10px] text-white/40 tabular-nums">{props.time}</span>
      </div>
      <div className="mt-1 truncate text-[11px] text-white/45">{props.line}</div>
    </button>
  )
}

/** Bloco rotulado do painel de detalhes. */
function Field({ label, children, action }: { label: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className={ui.label}>{label}</div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        {action}
      </div>
    </div>
  )
}

const codeBox = 'rounded-md border border-white/10 bg-[#0b0e12] px-3 py-2 font-mono text-[11px] break-all whitespace-pre-wrap select-text'

function DownloadDetails({ e, onCopy }: { e: ErrorEntry; onCopy(value: string, msg: string): void }) {
  // o job ainda está na fila com erro? então dá para tentar de novo só ele
  const job = useQueue((s) => (e.jobId ? s.jobs[e.jobId] : undefined))
  const cat = categoryOf(e.kind, e.message)
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <Badge cat={cat} />
            <span className="text-[11px] text-white/45">{kindLabel(e.kind)}</span>
          </div>
          <h3 className="text-[15px] leading-snug font-semibold">{e.title}</h3>
          <div className="text-[11px] text-white/45">
            {longTime(e.createdAt)} · tentativa {e.attempt}
            {!e.final && ' (o app tentou de novo depois)'}
          </div>
        </div>
        {job?.status === 'error' && (
          <button className={ui.btn} onClick={() => void window.api.queue.retryJob(job.id)}>
            <Icon name="retry" size={12} /> Tentar de novo
          </button>
        )}
      </div>

      <div className="rounded-lg border border-rose-500/30 bg-rose-500/7 px-3.5 py-3">
        <div className={`${ui.label} text-rose-300/90`}>Mensagem</div>
        <p className="mt-1 break-words whitespace-pre-wrap text-rose-100/90 select-text">{e.message || e.reason}</p>
      </div>

      <div className="rounded-lg border border-white/10 bg-white/2 px-3.5 py-3">
        <div className={ui.label}>O que fazer</div>
        <p className="mt-1 leading-relaxed text-white/80">
          <span className="text-white/55">Motivo: {e.reason}. </span>
          {CATEGORY[cat].tip}
        </p>
      </div>

      <Field label="URL" action={<button className={ui.ghost} onClick={() => onCopy(e.url, 'URL copiada.')}>Copiar</button>}>
        <div className={`${codeBox} text-blue-300`}>{e.url}</div>
      </Field>

      {e.command && (
        <Field label="Comando">
          <div className={`${codeBox} text-white/80`}>{e.command}</div>
          <button className={`${ui.ghost} mt-1.5 -ml-2`} onClick={() => onCopy(e.command!, 'Comando copiado.')}>
            <Icon name="copy" size={12} /> Copiar comando
          </button>
        </Field>
      )}
    </div>
  )
}

function TrackDetails({ t, onCopy, onReplace }: { t: Track; onCopy(value: string, msg: string): void; onReplace(): void }) {
  const cat: Category = t.availability === 'restricted' ? 'restricted' : 'unavailable'
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <Badge cat={cat}>{AVAIL_LABEL[t.availability]}</Badge>
          <h3 className="text-[15px] leading-snug font-semibold">{t.title === t.videoId ? `(sem título) ${t.videoId}` : t.title}</h3>
          <div className="text-[11px] text-white/45">
            Posição {t.index} na lista{t.channel && ` · ${t.channel}`}
          </div>
        </div>
        <button className={ui.btn} onClick={onReplace} title="Trocar por outro vídeo (link ou busca), mantendo a posição">
          <Icon name="swap" size={12} /> Substituir
        </button>
      </div>

      {t.availabilityReason && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/7 px-3.5 py-3">
          <div className={`${ui.label} text-rose-300/90`}>Motivo</div>
          <p className="mt-1 text-rose-100/90 select-text">{t.availabilityReason}</p>
        </div>
      )}

      <div className="rounded-lg border border-white/10 bg-white/2 px-3.5 py-3">
        <div className={ui.label}>O que fazer</div>
        <p className="mt-1 leading-relaxed text-white/80">{CATEGORY[cat].tip}</p>
      </div>

      <Field label="URL" action={<button className={ui.ghost} onClick={() => onCopy(t.url, 'URL copiada.')}>Copiar</button>}>
        <div className={`${codeBox} text-blue-300`}>{t.url}</div>
      </Field>
    </div>
  )
}
