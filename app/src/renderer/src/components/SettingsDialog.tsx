import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AntiBlockProfile, AudioPreference, CookieBrowser, CookiesTestResult, MediaKind, NumberMode, Settings, VideoContainer, VideoQuality } from '@shared/ipc'
import { VIDEO_QUALITIES } from '@shared/media'
import { PROFILES } from '@shared/antiblock'
import { matchingPreset, presetValuesFrom, presetValuesOf, upsertPreset } from '@shared/presets'
import { numberPrefix } from '@shared/tracks'
import { SITE_NAME, type Site } from '@shared/sites'
import { cleanError } from '@renderer/lib/ipcError'
import { useSettings } from '@renderer/store/settings'
import { missingVideoInfo, usePlaylist } from '@renderer/store/playlist'
import { useDeps } from '@renderer/store/deps'
import { useCookies, useExpiredLogins } from '@renderer/store/cookies'
import { DepsPanel } from './DepsPanel'
import { Icon, Segmented, Toggle, ui } from './ui'

export type SettingsTab = 'files' | 'network' | 'automation' | 'advanced' | 'deps'

const BROWSERS: Array<{ value: CookieBrowser | ''; label: string }> = [
  { value: '', label: 'Cookies colados ou arquivo' },
  { value: 'firefox', label: 'Firefox (recomendado)' },
  { value: 'chrome', label: 'Chrome' },
  { value: 'edge', label: 'Edge' },
  { value: 'brave', label: 'Brave' },
  { value: 'opera', label: 'Opera' },
  { value: 'vivaldi', label: 'Vivaldi' },
  { value: 'chromium', label: 'Chromium' }
]

export const AUDIO_OPTIONS: Array<{ value: AudioPreference; label: string; title: string }> = [
  { value: 'best', label: 'Melhor', title: 'Melhor áudio disponível (geralmente Opus), sem recodificar' },
  { value: 'opus', label: 'Opus', title: 'Opus (.opus)' },
  { value: 'm4a', label: 'AAC m4a', title: 'AAC (.m4a), toca em mais aparelhos' }
]

export const MEDIA_OPTIONS: Array<{ value: MediaKind; label: string; title: string }> = [
  { value: 'audio', label: 'Áudio', title: 'Só o áudio, no formato original (sem recodificar), com capa e tags' },
  { value: 'video', label: 'Vídeo', title: 'O vídeo com o melhor áudio original, num arquivo mp4 ou mkv' }
]

export const CONTAINER_OPTIONS: Array<{ value: VideoContainer; label: string; title: string }> = [
  { value: 'mp4', label: 'MP4', title: 'Abre em qualquer player e TV. Prefere H.264 + AAC; acima de 1080p usa VP9/AV1 dentro do mp4' },
  { value: 'mkv', label: 'MKV', title: 'Aceita qualquer codec sem converter; prefere AV1/VP9 (arquivos menores)' }
]

/** Extensão do arquivo final no padrão atual (exemplos de nome). */
export const defaultExt = (s: Settings): string =>
  s.mediaType === 'video' ? s.videoContainer : s.audioFormat === 'm4a' ? 'm4a' : 'opus'

/**
 * Formato padrão: tipo (áudio/vídeo) e, conforme o tipo, o formato do áudio ou a qualidade máxima e o
 * contêiner do vídeo. Ao passar para Vídeo, busca os formatos de vídeo das faixas do cache antigo.
 */
export function MediaPicker({ settings, save, className = '' }: SectionProps & { className?: string }) {
  const missing = usePlaylist((s) => Object.values(s.tracks).filter(missingVideoInfo).length)
  const fetchVideoInfo = usePlaylist((s) => s.fetchVideoInfo)
  const setMedia = async (v: MediaKind): Promise<void> => {
    await save({ mediaType: v }) // antes de buscar: o main só busca vídeo com o tipo Vídeo salvo
    if (v === 'video') fetchVideoInfo()
  }
  return (
    <div className={`space-y-2 ${className}`}>
      <Segmented value={settings.mediaType} options={MEDIA_OPTIONS} onChange={(v) => void setMedia(v)} />
      {settings.mediaType === 'audio' ? (
        <Segmented value={settings.audioFormat} options={AUDIO_OPTIONS} onChange={(v) => void save({ audioFormat: v })} />
      ) : (
        <div className="flex gap-2">
          <select
            className={`${ui.field} min-w-0 flex-1`}
            value={settings.videoQuality}
            onChange={(e) => void save({ videoQuality: e.target.value as VideoQuality })}
            title="Qualidade máxima: vídeos sem ela baixam a melhor abaixo (aviso âmbar na tabela)"
          >
            {VIDEO_QUALITIES.map((q) => (
              <option key={q.value} value={q.value}>{q.value === 'best' ? 'Melhor qualidade' : `Até ${q.label}`}</option>
            ))}
          </select>
          <Segmented className="w-28" value={settings.videoContainer} options={CONTAINER_OPTIONS} onChange={(v) => void save({ videoContainer: v })} />
        </div>
      )}
      {settings.mediaType === 'video' && missing > 0 && (
        <p className="text-[11px] text-amber-300/80">
          {missing} {missing === 1 ? 'faixa ainda sem' : 'faixas ainda sem'} detalhes de vídeo.{' '}
          <button className="text-blue-400 underline-offset-2 hover:underline" onClick={fetchVideoInfo}>buscar</button>
        </p>
      )}
    </div>
  )
}

export const PROTECTION_OPTIONS = (Object.keys(PROFILES) as AntiBlockProfile[]).map((k) => ({ value: k, label: PROFILES[k].label }))

export const NUMBER_MODES: Array<{ value: NumberMode; label: string; help: string }> = [
  { value: 'batch', label: 'Por download: 01, 02… em cada lote', help: 'Baixar as faixas 51 a 60 gera 01 a 10.' },
  { value: 'position', label: 'Pela posição na playlist (coluna #)', help: 'Baixar as faixas 51 a 60 gera 51 a 60 (largura pelo total da playlist: 051…).' }
]

/** Variáveis do template que viram atalhos clicáveis. */
const TEMPLATE_VARS = ['%(title)s', '%(uploader)s', '%(playlist_index)s', '%(ext)s']
const SAMPLE: Record<string, string> = { title: 'The Curse', uploader: 'Agnes Obel', channel: 'Agnes Obel', playlist_index: '3', id: 'dQw4w9WgXcQ' }

/** Nome de arquivo de exemplo para o template (prévia, não precisa ser exato). */
export function templateExample(template: string, ext: string, prefix: string | null): string {
  const name = template.replace(/%\((\w+)\)[-#0 +.\d]*[a-zA-Z]/g, (m, key: string) => (key === 'ext' ? ext : (SAMPLE[key] ?? m)))
  return prefix ? `${prefix} - ${name}` : name
}

interface SectionProps {
  settings: Settings
  save(patch: Partial<Settings>): Promise<void>
}

/** Escolher / salvar / excluir presets. `compact` = versão da coluna lateral. */
export function PresetPicker({ settings, save, compact = false }: SectionProps & { compact?: boolean }) {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const active = matchingPreset(settings, settings.presets)

  const saveAs = async (): Promise<void> => {
    try {
      const presets = upsertPreset(settings.presets, name, presetValuesFrom(settings), () => crypto.randomUUID())
      await save({ presets })
      setNaming(false)
      setName('')
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const select = (
    <select
      className={`${ui.field} min-w-0 flex-1 ${compact ? '' : 'border-transparent bg-transparent font-medium'}`}
      value={active?.id ?? ''}
      onChange={(e) => {
        const p = settings.presets.find((x) => x.id === e.target.value)
        if (p) void save(presetValuesOf(p))
      }}
      aria-label="Preset"
    >
      <option value="" disabled>{settings.presets.length ? 'Personalizado' : 'Nenhum preset salvo'}</option>
      {settings.presets.map((p) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </select>
  )

  const nameInput = (
    <div className="flex min-w-0 flex-1 gap-1">
      <input
        className={`${ui.field} min-w-0 flex-1`}
        autoFocus
        placeholder="nome do preset"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void saveAs()
          if (e.key === 'Escape') setNaming(false)
        }}
      />
      <button className={ui.primary} onClick={() => void saveAs()}>Salvar</button>
      <button className={ui.ghost} onClick={() => setNaming(false)} aria-label="Cancelar"><Icon name="x" /></button>
    </div>
  )

  if (compact) {
    return (
      <div className="space-y-1">
        <div className="flex gap-1.5">
          {naming ? nameInput : (
            <>
              {select}
              <button className={`${ui.btn} px-2`} onClick={() => setNaming(true)} title="Salvar as configurações atuais como preset" aria-label="Salvar como preset">
                <Icon name="save" />
              </button>
            </>
          )}
        </div>
        {error && <p className="text-[11px] text-rose-300">{error}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0f1318] py-0.5 pr-0.5 pl-3">
        <span className={ui.label}>Preset</span>
        {naming ? <div className="ml-2 flex min-w-64 flex-1">{nameInput}</div> : (
          <>
            {select}
            {active && (
              <button
                className={`${ui.ghost} hover:text-rose-300`}
                title={`Excluir o preset "${active.name}"`}
                aria-label="Excluir preset"
                onClick={() => void save({ presets: settings.presets.filter((p) => p.id !== active.id) })}
              >
                <Icon name="trash" />
              </button>
            )}
            <button className={ui.btn} onClick={() => setNaming(true)}>Salvar como…</button>
          </>
        )}
      </div>
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
    </div>
  )
}

/** Linha de opção: título e descrição à esquerda, controle à direita, conteúdo extra embaixo. */
function Row({ title, description, aside, children }: { title: string; description?: ReactNode; aside?: ReactNode; children?: ReactNode }) {
  return (
    <div className="border-b border-white/6 py-4 last:border-0">
      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-white/90">{title}</div>
          {description && <div className="mt-0.5 text-xs text-white/45">{description}</div>}
        </div>
        {aside && <div className="flex shrink-0 flex-col items-end">{aside}</div>}
      </div>
      {children && <div className="mt-3">{children}</div>}
    </div>
  )
}

function FilesTab({ settings, save }: SectionProps) {
  const [tpl, setTpl] = useState(settings.outputTemplate)
  const tplRef = useRef<HTMLInputElement>(null)
  useEffect(() => setTpl(settings.outputTemplate), [settings.outputTemplate])
  const commitTpl = (v: string): void => {
    if (v.trim() && v.trim() !== settings.outputTemplate) void save({ outputTemplate: v.trim() })
  }
  const insertVar = (v: string): void => {
    const el = tplRef.current
    const at = el?.selectionStart ?? tpl.length
    const end = el?.selectionEnd ?? at
    const next = tpl.slice(0, at) + v + tpl.slice(end)
    setTpl(next)
    commitTpl(next)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(at + v.length, at + v.length)
    })
  }
  const ext = defaultExt(settings)
  const mode = NUMBER_MODES.find((m) => m.value === settings.numberMode) ?? NUMBER_MODES[0]

  return (
    <>
      <Row
        title="Pasta de destino"
        description="Também é a pasta onde o Console roda os comandos."
        aside={
          <div className="flex w-80 gap-1.5">
            <input className={`${ui.field} min-w-0 flex-1 font-mono`} value={settings.outputDir} readOnly title={settings.outputDir} />
            <button
              className={ui.btn}
              onClick={async () => {
                const dir = await window.api.dialog.pickFolder(settings.outputDir)
                if (dir) await save({ outputDir: dir })
              }}
            >
              Escolher…
            </button>
          </div>
        }
      />
      <Row
        title="Nome do arquivo"
        description="Template do yt-dlp. Clique numa variável para inserir."
        aside={
          <div className="w-80 space-y-1.5">
            <input
              ref={tplRef}
              className={`${ui.field} w-full font-mono`}
              value={tpl}
              onChange={(e) => setTpl(e.target.value)}
              onBlur={(e) => commitTpl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <div className="flex flex-wrap gap-1">
              {TEMPLATE_VARS.map((v) => (
                <button
                  key={v}
                  className="rounded border border-white/10 bg-white/4 px-1.5 py-0.5 font-mono text-[10px] text-white/70 hover:bg-white/10 hover:text-white"
                  onMouseDown={(e) => e.preventDefault()} // não tira o foco do campo (mantém a posição do cursor)
                  onClick={() => insertVar(v)}
                >
                  {v}
                </button>
              ))}
            </div>
            <div className="text-[11px] text-white/40">
              Exemplo: <span className="font-mono text-white/70">{templateExample(tpl, ext, settings.numberFiles ? numberPrefix(1, 1) : null)}</span>
            </div>
          </div>
        }
      />
      <Row
        title="Formato padrão"
        description="Áudio sem recodificar, ou vídeo com a qualidade máxima escolhida. Cada faixa pode ter um formato próprio na tabela, e a barra de seleção aplica um formato a várias de uma vez."
      >
        <MediaPicker className="w-80" settings={settings} save={save} />
      </Row>
      <Row
        title="Numerar arquivos na ordem escolhida"
        description={'Adiciona um número no início do nome. Ex.: "001 - Título".'}
        aside={<Toggle label="Numerar arquivos" checked={settings.numberFiles} onChange={(v) => void save({ numberFiles: v })} />}
      >
        {settings.numberFiles && (
          <div className="max-w-80 space-y-1">
            <select className={`${ui.field} w-full`} value={settings.numberMode} onChange={(e) => void save({ numberMode: e.target.value as NumberMode })}>
              {NUMBER_MODES.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <p className={ui.help}>{mode.help}</p>
          </div>
        )}
      </Row>
      <Row
        title="Recortar capa para quadrado"
        description="Desligado mantém a proporção original da miniatura."
        aside={<Toggle label="Recortar capa" checked={settings.cropThumbnail} onChange={(v) => void save({ cropThumbnail: v })} />}
      />
    </>
  )
}

function NetworkTab({ settings, save }: SectionProps) {
  return (
    <>
      <Row title="Proteção contra bloqueio do YouTube" description={PROFILES[settings.antiBlock]?.description}>
        <Segmented className="w-72" value={settings.antiBlock} options={PROTECTION_OPTIONS} onChange={(v) => void save({ antiBlock: v })} />
      </Row>
      <Row
        title="Limite de velocidade"
        description="Vazio = sem limite. Ex.: 2M, 500K."
        aside={
          <input
            key={`rate-${settings.limitRate}`}
            className={`${ui.field} w-40 font-mono`}
            placeholder="sem limite"
            defaultValue={settings.limitRate}
            onBlur={(e) => void save({ limitRate: e.target.value.trim() })}
          />
        }
      />
      <CookiesRow settings={settings} save={save} />
    </>
  )
}

const COOKIES_EXTENSION = {
  chrome: 'https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc',
  firefox: 'https://addons.mozilla.org/firefox/addon/get-cookies-txt-locally/'
}

/** Cookies (R12): colados (um login por site), arquivo cookies.txt ou navegador. */
function CookiesRow({ settings, save }: SectionProps) {
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<CookiesTestResult | null>(null)
  const saved = useCookies((s) => s.saved)
  const refresh = useCookies((s) => s.refresh)
  const ownFile = !!saved && settings.cookiesFile !== '' && settings.cookiesFile !== saved.file // cookies.txt escolhido pelo usuário
  const enabled = !!settings.cookiesBrowser || ownFile

  useEffect(() => void refresh(), [refresh])

  const paste = async (): Promise<void> => {
    try {
      setResult(await window.api.cookies.paste())
      await refresh()
    } catch (e) {
      setResult({ ok: false, message: cleanError(e) })
    }
  }
  const remove = async (site: Site): Promise<void> => {
    setResult(null)
    try {
      useCookies.setState({ saved: await window.api.cookies.remove(site) })
    } catch (e) {
      setResult({ ok: false, message: cleanError(e) })
    }
  }

  const test = async (): Promise<void> => {
    setTesting(true)
    setResult(null)
    try {
      setResult(await window.api.cookies.test())
    } finally {
      setTesting(false)
    }
  }

  return (
    <Row
      title="Cookies"
      description="Para o que exige login: restrição de idade, conteúdo sensível do X, privados seus e de membros. Use com moderação: muitas requisições com a sua conta podem levar a bloqueio dela."
    >
      <div className="max-w-md space-y-2">
        <select
          className={`${ui.field} w-full`}
          value={settings.cookiesBrowser}
          onChange={(e) => {
            setResult(null)
            void save({ cookiesBrowser: e.target.value as CookieBrowser | '' })
          }}
        >
          {BROWSERS.map((b) => (
            <option key={b.value} value={b.value}>{b.label}</option>
          ))}
        </select>
        {settings.cookiesBrowser ? (
          <input
            key={`profile-${settings.cookiesProfile}`}
            className={`${ui.field} w-full`}
            placeholder="perfil (opcional, ex.: Profile 1)"
            defaultValue={settings.cookiesProfile}
            onBlur={(e) => void save({ cookiesProfile: e.target.value.trim() })}
          />
        ) : (
          ownFile ? (
            <div className="flex gap-1.5">
              <input className={`${ui.field} min-w-0 flex-1 font-mono`} value={settings.cookiesFile} readOnly title={settings.cookiesFile} />
              <button className={ui.btn} onClick={() => void save({ cookiesFile: saved.sites.length ? saved.file : '' })}>Remover</button>
            </div>
          ) : (
            <>
              {saved?.sites.map((c) => (
                <div key={c.site} className="flex items-center gap-2 text-xs">
                  <span className="font-medium">{SITE_NAME[c.site]}</span>
                  <span className={`flex-1 ${c.expired ? 'text-rose-300' : 'text-white/60'}`}>
                    {c.expired ? `${c.expires ? `login vencido em ${new Date(c.expires).toLocaleDateString('pt-BR')}` : 'sessão encerrada pelo site'}: cole de novo` : c.expires ? `login até ${new Date(c.expires).toLocaleDateString('pt-BR')}` : 'com login'}
                  </span>
                  <button className={ui.btn} onClick={() => void remove(c.site)} aria-label={`Remover cookies: ${SITE_NAME[c.site]}`}>Remover</button>
                </div>
              ))}
              <div className="flex gap-1.5">
                <button className={ui.btn} onClick={() => void paste()}>Colar cookies</button>
                <button
                  className={ui.btn}
                  onClick={async () => {
                    const f = await window.api.dialog.pickFile('cookies.txt (Netscape)', ['txt'])
                    if (f) await save({ cookiesFile: f })
                  }}
                >
                  Usar um arquivo…
                </button>
              </div>
            </>
          )
        )}
        <div className="flex items-center gap-2 text-xs">
          {enabled && (
            <button className={ui.btn} disabled={testing} onClick={() => void test()} title="Consulta um vídeo do YouTube com os cookies. Não confere o login dos outros sites.">
              {testing ? 'Testando…' : 'Testar'}
            </button>
          )}
          {result && <span className={result.ok ? 'text-emerald-300' : 'text-rose-300'}>{result.ok ? '✓ ' : '✗ '}{result.message}</span>}
        </div>
        {!settings.cookiesBrowser && !ownFile && (
          <p className={ui.help}>
            Recomendado: a extensão <strong className="font-semibold text-white/60">Get cookies.txt LOCALLY</strong> (
            <a className="text-blue-400 hover:underline" href={COOKIES_EXTENSION.chrome} target="_blank" rel="noreferrer">Chrome, Edge, Brave…</a> ou{' '}
            <a className="text-blue-400 hover:underline" href={COOKIES_EXTENSION.firefox} target="_blank" rel="noreferrer">Firefox</a>), de código aberto, que
            não envia os cookies para fora. Com a conta conectada, abra o site e use a extensão para copiar os cookies.
          </p>
        )}
        {!settings.cookiesBrowser && !ownFile && (
          <p className={ui.help}>
            Copie os cookies do site no formato Netscape e clique em Colar. Repita para cada site (YouTube, Instagram, Facebook, X): colar um não apaga os
            outros. Ficam só neste computador, sem criptografia.
          </p>
        )}
        {settings.cookiesBrowser && settings.cookiesBrowser !== 'firefox' && (
          <p className="text-[11px] text-amber-300/80">Chrome/Edge recentes costumam bloquear a leitura dos cookies; se o teste falhar, feche o navegador, cole os cookies (primeira opção da lista) ou use o Firefox.</p>
        )}
      </div>
    </Row>
  )
}

const AUTOMATIONS: Array<{ key: 'autoM3u' | 'orderFileDates' | 'clipboardWatch' | 'clipboardAutoLoad' | 'notifyOnFinish'; title: string; description: string }> = [
  { key: 'autoM3u', title: 'Gerar playlist .m3u8 ao terminar a fila', description: 'Salva a playlist na pasta de destino, na ordem exibida.' },
  {
    key: 'orderFileDates',
    title: 'Ajustar datas dos arquivos na ordem da playlist',
    description: 'Ao gerar o M3U, as datas dos arquivos seguem a ordem: ordenar a pasta por data = ordem da playlist.'
  },
  { key: 'clipboardWatch', title: 'Oferecer carregar links copiados', description: 'Mostra um aviso quando você copia um link do YouTube, de um post/reel do Instagram, de um vídeo/reel do Facebook ou de um tweet do X.' },
  { key: 'clipboardAutoLoad', title: 'Adicionar links copiados automaticamente', description: 'Os mesmos links entram direto na lista, sem o aviso. Não inicia o download.' },
  { key: 'notifyOnFinish', title: 'Notificar ao terminar ou pausar por bloqueio', description: 'Notificação do sistema quando a fila termina ou o site limita as requisições.' }
]

function AutomationTab({ settings, save }: SectionProps) {
  return (
    <>
      {AUTOMATIONS.map((a) => (
        <Row key={a.key} title={a.title} description={a.description} aside={<Toggle label={a.title} checked={settings[a.key]} onChange={(v) => void save({ [a.key]: v })} />} />
      ))}
    </>
  )
}

function AdvancedTab({ settings, save }: SectionProps) {
  return (
    <>
      <Row title="Argumentos extras do yt-dlp" description="Anexados a todo comando de download. Ex.: --embed-chapters">
        <input
          key={`extra-${settings.extraArgs}`}
          className={`${ui.field} w-full max-w-md font-mono`}
          placeholder="ex.: --embed-chapters"
          defaultValue={settings.extraArgs}
          onBlur={(e) => void save({ extraArgs: e.target.value })}
        />
      </Row>
      <Row
        title="Canal do yt-dlp"
        description="stable é o recomendado; nightly recebe correções antes (útil quando o YouTube muda algo)."
        aside={
          <Segmented
            className="w-40"
            value={settings.ytdlpChannel}
            options={[
              { value: 'stable', label: 'stable' },
              { value: 'nightly', label: 'nightly' }
            ]}
            onChange={(v) => void save({ ytdlpChannel: v })}
          />
        }
      />
    </>
  )
}

const TAB_INFO: Record<SettingsTab, { title: string; description: string }> = {
  files: { title: 'Arquivos', description: 'Onde os downloads são salvos e como cada arquivo é nomeado.' },
  network: { title: 'Rede e proteção', description: 'Velocidade, pausas entre downloads e acesso com a sua conta.' },
  automation: { title: 'Automação', description: 'O que o app faz sozinho.' },
  advanced: { title: 'Avançado', description: 'Opções para quem conhece o yt-dlp.' },
  deps: { title: 'Dependências', description: 'Programas que o app usa para baixar e converter.' }
}

export function SettingsDialog({ initialTab = 'files', onClose }: { initialTab?: SettingsTab; onClose(): void }) {
  const settings = useSettings((s) => s.settings)
  const save = useSettings((s) => s.save)
  const deps = useDeps((s) => s.statuses)
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const expiredLogins = useExpiredLogins().length > 0

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!settings) return null

  const missing = deps.filter((d) => !d.installed).length
  const stuck = deps.some((d) => d.unresponsive)
  const activeAutomations = AUTOMATIONS.filter((a) => settings[a.key]).length
  const badges: Record<SettingsTab, ReactNode> = {
    files: null,
    network: expiredLogins ? <span className="text-amber-300">vencido</span> : <span className="text-white/40">{PROFILES[settings.antiBlock]?.label}</span>,
    automation: <span className="text-white/40">{activeAutomations} {activeAutomations === 1 ? 'ativa' : 'ativas'}</span>,
    advanced: null,
    deps: deps.length === 0 ? null : missing ? <span className="text-rose-300">faltam {missing}</span> : stuck ? <span className="text-amber-300">sem resposta</span> : <span className="text-emerald-400">ok</span>
  }
  const props = { settings, save }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex h-full max-h-[680px] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12161c] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Configurações"
      >
        {/* cabeçalho: título + preset */}
        <div className="border-b border-white/10 px-5 pt-4 pb-3">
          <div className="flex items-center gap-4">
            <h2 className="text-[15px] font-semibold">Configurações</h2>
            <div className="min-w-0 flex-1">
              <PresetPicker {...props} />
            </div>
            <button className={ui.ghost} onClick={onClose} aria-label="Fechar"><Icon name="x" size={16} /></button>
          </div>
          <p className="mt-2 text-xs text-white/40">O preset guarda formato, capa, nome do arquivo, numeração, proteção, limite e argumentos extras.</p>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* abas */}
          <nav className="w-52 shrink-0 space-y-0.5 border-r border-white/10 p-2.5">
            {(Object.keys(TAB_INFO) as SettingsTab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs ${tab === t ? 'bg-white/8 font-semibold text-white' : 'text-white/60 hover:bg-white/4 hover:text-white'}`}
              >
                <span className={`size-1.5 shrink-0 rounded-full ${tab === t ? 'bg-blue-500' : 'bg-transparent'}`} />
                <span className="min-w-0 flex-1">{TAB_INFO[t].title}</span>
                {badges[t] && <span className="shrink-0 text-[10px]">{badges[t]}</span>}
              </button>
            ))}
          </nav>

          {/* conteúdo da aba */}
          <div className="min-w-0 flex-1 overflow-auto px-6 py-5">
            <h3 className="text-sm font-semibold">{TAB_INFO[tab].title}</h3>
            <p className="mb-2 text-xs text-white/45">{TAB_INFO[tab].description}</p>
            {tab === 'files' && <FilesTab {...props} />}
            {tab === 'network' && <NetworkTab {...props} />}
            {tab === 'automation' && <AutomationTab {...props} />}
            {tab === 'advanced' && <AdvancedTab {...props} />}
            {tab === 'deps' && <DepsPanel />}
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-white/10 px-5 py-3 text-xs text-white/45">
          <Icon name="check" className="text-emerald-400" />
          <span className="flex-1">As alterações são salvas automaticamente.</span>
          <button className={`${ui.primary} px-4`} onClick={onClose}>Concluir</button>
        </div>
      </div>
    </div>
  )
}
