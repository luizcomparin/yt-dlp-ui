import { useEffect, useRef, useState } from 'react'
import type { AppInfo } from '@shared/ipc'
import { Sidebar } from './components/Sidebar'
import { SettingsDialog, type SettingsTab } from './components/SettingsDialog'
import { QueuePanel } from './components/QueuePanel'
import { ErrorsDialog } from './components/ErrorsDialog'
import { ConsoleDialog } from './components/ConsoleDialog'
import { CdExportDialog } from './components/CdExportDialog'
import { CookiesNotice } from './components/CookiesNotice'
import { UpdateNotice } from './components/UpdateNotice'
import { Icon, ui } from './components/ui'
import { useCd } from './store/cdexport'
import { useConsole } from './store/console'
import { useErrors } from './store/errors'
import { PlaylistView } from './components/PlaylistView'
import { useQueue } from './store/queue'
import { usePlaylist } from './store/playlist'
import { useDeps } from './store/deps'
import { useSettings } from './store/settings'
import { usePersistentState } from './lib/usePersistentState'
import { lastUrl } from './store/session'
import { SITE_NAME, siteOfUrl } from '@shared/sites'
import { copiedByApp } from './lib/clipboard'

/** Botão de texto do cabeçalho (Console, CD / MP3, Erros). `active` = algo rodando. */
const headerBtn = (active: boolean): string =>
  `inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${active ? 'bg-blue-500/15 text-blue-300' : 'text-white/70 hover:bg-white/6 hover:text-white'}`

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  // reabre com o último link da lista (a sessão recarrega a lista no startup)
  const [url, setUrl] = useState(() => lastUrl())
  const counts = useQueue((s) => s.state?.counts)
  const activeJobs = counts ? counts.running + counts.queued : 0
  const outputDir = useSettings((s) => s.settings?.outputDir)
  const load = usePlaylist((s) => s.load)
  const deps = useDeps((s) => s.statuses)
  const refreshDeps = useDeps((s) => s.refresh)
  const [showSidebar, setShowSidebar] = usePersistentState('ui.showSettings', true)
  const [showDownloads, setShowDownloads] = usePersistentState('ui.showQueue', true)
  /** Modal de configurações aberto (e em qual aba). */
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null)

  const [showErrors, setShowErrors] = useState(false)
  const [showConsole, setShowConsole] = useState(false)
  const [showCd, setShowCd] = useState(false)
  const cdRunning = useCd((s) => !!s.exportState?.running)
  const [clipUrl, setClipUrl] = useState<string | null>(null)
  const consoleRunning = useConsole((s) => s.running)
  const unseenErrors = useErrors((s) => s.unseen)
  const failedJobs = counts?.error ?? 0

  /** Falta algo obrigatório, ou está instalado e não responde: abre a aba Dependências, que explica. */
  const missingDeps = deps.some((d) => d.name !== 'deno' && (!d.installed || d.unresponsive))

  useEffect(() => {
    void window.api.getAppInfo().then(setInfo)
    void refreshDeps()
    void useSettings.getState().load()
  }, [refreshDeps])

  // R11: link copiado → adiciona à lista (se automático) ou oferece carregar (some sozinho após 20 s)
  useEffect(() => {
    let hide: ReturnType<typeof setTimeout> | null = null
    const off = window.api.clipboard.onUrl((u) => {
      if (usePlaylist.getState().sources.some((x) => x.url === u)) return // já está na lista
      if (copiedByApp(u)) return // copiado pelo próprio app ("copiar link" de uma faixa)
      if (hide) clearTimeout(hide)
      // com a janela "substituir" aberta, o link copiado costuma ser para ela: só pergunta
      if (useSettings.getState().settings?.clipboardAutoLoad && !usePlaylist.getState().replacing) {
        setClipUrl(null)
        void load(u, false, true)
        return
      }
      setClipUrl(u)
      hide = setTimeout(() => setClipUrl(null), 20_000)
    })
    return () => {
      off()
      if (hide) clearTimeout(hide)
    }
  }, [load])

  // trocar a pasta de destino muda o que conta como "já baixada"
  useEffect(() => {
    if (outputDir) void usePlaylist.getState().refreshFolder(outputDir)
  }, [outputDir])

  // sem yt-dlp/ffmpeg o app não funciona: abre as configurações na aba Dependências (uma vez por abertura do app)
  const depsPrompted = useRef(false)
  useEffect(() => {
    if (missingDeps && !depsPrompted.current) {
      depsPrompted.current = true
      setSettingsTab('deps')
    }
  }, [missingDeps])

  const submit = (): void => {
    const target = url.trim()
    if (target) void load(target)
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-white/10 bg-[#0e1116] px-3 py-2.5">
        <button
          className={`${ui.ghost} px-1.5 ${showSidebar ? 'text-white' : ''}`}
          onClick={() => setShowSidebar(!showSidebar)}
          title={showSidebar ? 'Esconder a coluna lateral' : 'Mostrar a coluna lateral'}
          aria-label="Coluna lateral"
        >
          <Icon name="panel" size={16} />
        </button>
        <div className="mr-2 flex shrink-0 items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md bg-blue-500 text-white">
            <Icon name="download" size={13} strokeWidth={2.5} />
          </span>
          <span className="text-[13px] font-semibold">yt-dlp UI</span>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-white/10 bg-[#0b0e12] px-2.5 focus-within:border-blue-500/70">
          <Icon name="link" className="text-white/35" />
          <input
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[13px] outline-none placeholder:text-white/30"
            placeholder="Cole o link de uma playlist ou vídeo do YouTube, ou de um post do Instagram, Facebook ou X…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </div>
        <button className={`${ui.primary} px-5 py-2 text-[13px]`} disabled={!url.trim()} onClick={submit}>
          Carregar
        </button>
        <span className="w-2" />
        <button className={headerBtn(consoleRunning)} onClick={() => setShowConsole(true)} title="Console: executar comandos do yt-dlp, ffmpeg, ffprobe e deno">
          <Icon name="terminal" />
          Console
        </button>
        <button
          className={headerBtn(cdRunning)}
          onClick={() => setShowCd(true)}
          title="CD / MP3: converter os arquivos baixados (ou de uma pasta) para gravar CD de MP3 ou CD de áudio"
        >
          <Icon name="disc" />
          CD / MP3{cdRunning && ' …'}
        </button>
        <button className={headerBtn(false)} onClick={() => setShowErrors(true)} title="Log de erros: falhas de download e faixas indisponíveis">
          <Icon name="alert" />
          Erros
          {failedJobs > 0 ? (
            <span className="min-w-4 rounded-full bg-rose-500/80 px-1 text-center text-[10px] leading-4 font-semibold text-white">{failedJobs}</span>
          ) : (
            unseenErrors > 0 && <span className="size-1.5 rounded-full bg-rose-400" title="Erros novos no log" />
          )}
        </button>
        <span className="mx-1 h-5 w-px bg-white/10" />
        <button className={`${ui.ghost} relative px-1.5`} onClick={() => setSettingsTab('files')} title="Configurações" aria-label="Configurações">
          <Icon name="settings" size={15} />
          {missingDeps && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-rose-500" />}
        </button>
        <button
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs ${showDownloads ? 'border-white/15 bg-white/8 text-white' : 'border-transparent text-white/70 hover:bg-white/6'}`}
          onClick={() => setShowDownloads(!showDownloads)}
          title={showDownloads ? 'Esconder a fila' : 'Mostrar a fila'}
        >
          <Icon name="list" />
          Fila
          {activeJobs > 0 && <span className="text-[10px] text-blue-300">{activeJobs} {activeJobs === 1 ? 'ativo' : 'ativos'}</span>}
        </button>
      </header>
      <CookiesNotice onOpen={() => setSettingsTab('network')} />

      <div className="flex min-h-0 flex-1">
        {showSidebar && (
          <aside className="w-60 shrink-0 border-r border-white/10 bg-[#0e1116]">
            <Sidebar openSettings={(tab) => setSettingsTab(tab ?? 'files')} />
          </aside>
        )}
        <main className="min-w-0 flex-1">
          <PlaylistView />
        </main>
        {showDownloads && (
          <aside className="w-80 shrink-0 border-l border-white/10 bg-[#0e1116]">
            <QueuePanel />
          </aside>
        )}
      </div>

      {settingsTab && <SettingsDialog initialTab={settingsTab} onClose={() => setSettingsTab(null)} />}
      {showErrors && <ErrorsDialog onClose={() => setShowErrors(false)} />}
      {showConsole && <ConsoleDialog onClose={() => setShowConsole(false)} />}
      {showCd && <CdExportDialog onClose={() => setShowCd(false)} />}

      {clipUrl && (
        <div className={`fixed top-16 ${showDownloads ? 'right-84' : 'right-4'} z-40 w-80 rounded-lg border border-white/10 bg-[#161b22] p-3 shadow-2xl`} role="status">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold">
            <Icon name="copy" className="text-white/50" />
            Link do {SITE_NAME[siteOfUrl(clipUrl)]} copiado
          </div>
          <div className="mb-3 truncate pl-6 font-mono text-[11px] text-white/45" title={clipUrl}>{clipUrl}</div>
          <div className="flex justify-end gap-2">
            <button className={ui.ghost} onClick={() => setClipUrl(null)}>Ignorar</button>
            <button
              className={ui.primary}
              onClick={() => {
                setUrl(clipUrl)
                void load(clipUrl)
                setClipUrl(null)
              }}
            >
              Carregar
            </button>
          </div>
        </div>
      )}

      <footer className="flex items-center gap-3 border-t border-white/10 bg-[#0e1116] px-4 py-1.5 text-[11px] text-white/40">
        <span className="flex-1">{info ? `yt-dlp UI v${info.version} · Electron ${info.electron} · Node ${info.node}` : 'conectando…'}</span>
        <UpdateNotice />
      </footer>
    </div>
  )
}
