import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ConsoleTool } from '@shared/ipc'
import { useConsole } from '@renderer/store/console'
import { usePersistentState } from '@renderer/lib/usePersistentState'
import { useSettings } from '@renderer/store/settings'
import { Icon, ui } from './ui'

const TOOLS: ConsoleTool[] = ['yt-dlp', 'ffmpeg', 'ffprobe', 'deno']

/** Exemplos prontos (clicar preenche o campo). */
const EXAMPLES: Array<{ tool: ConsoleTool; args: string; label: string }> = [
  { tool: 'yt-dlp', args: '-F "URL"', label: 'listar formatos de um vídeo' },
  { tool: 'yt-dlp', args: '--simulate --print "%(title)s | %(duration_string)s | %(upload_date)s" "URL"', label: 'título, duração e data' },
  { tool: 'yt-dlp', args: '-f bestaudio -x --embed-thumbnail --embed-metadata "URL"', label: 'baixar áudio manualmente' },
  { tool: 'yt-dlp', args: '--version', label: 'versão' },
  { tool: 'ffprobe', args: '-hide_banner "arquivo.opus"', label: 'inspecionar um arquivo baixado' },
  { tool: 'ffmpeg', args: '-version', label: 'versão do ffmpeg' }
]

interface HistoryItem {
  tool: ConsoleTool
  args: string
}

const kbd = 'rounded border border-white/15 bg-white/5 px-1 font-mono text-[10px] text-white/70'

/** Separa "yt-dlp -F url" em ferramenta + argumentos; sem nome na frente, usa a última ferramenta. */
function parseCommand(text: string, fallback: ConsoleTool): { tool: ConsoleTool; args: string } {
  const a = text.trim()
  const first = a.split(/\s+/)[0]?.toLowerCase().replace(/\.exe$/, '')
  if (TOOLS.includes(first as ConsoleTool)) return { tool: first as ConsoleTool, args: a.slice(a.indexOf(' ') >= 0 ? a.indexOf(' ') + 1 : a.length).trim() }
  return { tool: fallback, args: a }
}

/** Classe de cada linha da saída: comando em verde, metadados apagados, ERROR/WARNING coloridos. */
function lineClass(stream: string, text: string): string {
  if (stream === 'meta') return text.startsWith('$ ') ? 'text-emerald-400' : 'text-white/35'
  if (stream === 'stderr') return /^ERROR:/.test(text) ? 'text-rose-300' : /^WARNING:/.test(text) ? 'text-amber-300/80' : 'text-white/55'
  return 'text-white/90'
}

/** Console (R8): executa yt-dlp/ffmpeg/ffprobe/deno com argumentos livres. */
export function ConsoleDialog({ onClose }: { onClose: () => void }) {
  const lines = useConsole((s) => s.lines)
  const running = useConsole((s) => s.running)
  const clear = useConsole((s) => s.clear)
  const addMeta = useConsole((s) => s.addMeta)
  const outputDir = useSettings((s) => s.settings?.outputDir)
  // última ferramenta usada: vale quando o comando é digitado sem o nome na frente
  const [tool, setTool] = usePersistentState<ConsoleTool>('console.tool', 'yt-dlp')
  const [useAppArgs, setUseAppArgs] = usePersistentState('console.useAppArgs', true)
  const [history, setHistory] = usePersistentState<HistoryItem[]>('console.history', [])
  const [text, setText] = useState('')
  const [hIndex, setHIndex] = useState<number | null>(null)
  const outRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // rolagem automática, a menos que o usuário tenha subido para ler
  useLayoutEffect(() => {
    const el = outRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [lines])

  const fill = (value: string): void => {
    setText(value)
    setHIndex(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  /** "Inserir": troca (ou põe) o nome da ferramenta no começo do comando. */
  const insertTool = (t: ConsoleTool): void => {
    const { args } = parseCommand(text, tool)
    setTool(t)
    fill(`${t} ${args}`.trimEnd() + (args ? '' : ' '))
  }

  const runCmd = async (): Promise<void> => {
    if (!text.trim()) return
    const { tool: t, args: a } = parseCommand(text, tool)
    setTool(t)
    try {
      await window.api.console.run({ tool: t, args: a, useAppArgs })
      setHistory([{ tool: t, args: a }, ...history.filter((h) => !(h.tool === t && h.args === a))].slice(0, 50))
      setText('')
      setHIndex(null)
      stickToBottom.current = true
    } catch (e) {
      addMeta(`erro: ${(e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
    }
  }

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' && !running) void runCmd()
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (!history.length) return
      e.preventDefault()
      const next = e.key === 'ArrowUp' ? Math.min((hIndex ?? -1) + 1, history.length - 1) : (hIndex ?? 0) - 1
      if (next < 0) {
        setHIndex(null)
        setText('')
      } else {
        setHIndex(next)
        setTool(history[next].tool)
        setText(`${history[next].tool} ${history[next].args}`)
      }
    } else if (e.key === 'c' && e.ctrlKey && running && !window.getSelection()?.toString()) {
      void window.api.console.kill()
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex h-full max-h-[820px] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0b0e12] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Console"
      >
        <div className="flex items-center gap-3 border-b border-white/10 bg-[#12161c] px-5 py-3.5">
          <Icon name="terminal" size={16} className="text-blue-400" />
          <h2 className="text-[15px] font-semibold">Console</h2>
          {outputDir && (
            <span
              className="flex min-w-0 items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-0.5 font-mono text-[10px] text-white/60"
              title="Os comandos rodam nesta pasta (a pasta de destino)"
            >
              <Icon name="folder" size={11} className="shrink-0" />
              <span className="truncate">{outputDir}</span>
            </span>
          )}
          <span className="flex-1" />
          <button className={ui.ghost} onClick={() => void navigator.clipboard.writeText(lines.map((l) => l.text).join('\n'))} disabled={!lines.length}>
            Copiar saída
          </button>
          <button className={ui.ghost} onClick={clear} disabled={!lines.length}>Limpar</button>
          <button className={ui.ghost} onClick={onClose} aria-label="Fechar"><Icon name="x" size={16} /></button>
        </div>

        <div
          ref={outRef}
          onScroll={(e) => {
            const el = e.currentTarget
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
          }}
          className="min-h-0 flex-1 overflow-auto px-5 py-4 font-mono text-[12px] leading-5 break-all whitespace-pre-wrap select-text"
        >
          {lines.length === 0 ? (
            <div className="text-white/35">
              <div className="mb-1">Digite um comando e pressione Enter. Exemplos (clique para usar):</div>
              {EXAMPLES.map((x, i) => (
                <div key={i} className="cursor-pointer text-emerald-400/70 hover:text-emerald-300" onClick={() => fill(`${x.tool} ${x.args}`)}>
                  {`$ ${x.tool} ${x.args}`}
                  <span className="text-white/30">{`   # ${x.label}`}</span>
                </div>
              ))}
            </div>
          ) : (
            lines.map((l, i) => (
              <div key={i} className={lineClass(l.stream, l.text)}>
                {l.text}
              </div>
            ))
          )}
        </div>

        <div className="space-y-2.5 border-t border-white/10 bg-[#12161c] px-5 py-3">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/45">
            <span className="mr-0.5">Inserir</span>
            {TOOLS.map((t) => (
              <button
                key={t}
                className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white/80 hover:bg-white/10 hover:text-white"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertTool(t)}
              >
                {t}
              </button>
            ))}
            <label
              className="ml-3 flex items-center gap-1.5"
              title="Só para o yt-dlp: adiciona --ffmpeg-location, --js-runtimes (deno), cookies e --encoding utf-8 configurados no app"
            >
              <input type="checkbox" checked={useAppArgs} onChange={(e) => setUseAppArgs(e.target.checked)} />
              usar config. do app
            </label>
            <span className="flex-1" />
            <span className={kbd}>↑</span>
            <span className={kbd}>↓</span>
            <span className="mr-2">histórico</span>
            <span className={kbd}>Ctrl</span>+<span className={kbd}>C</span>
            <span>parar</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-white/15 bg-[#0b0e12] px-3 focus-within:border-blue-500/70">
              <span className="font-mono text-sm text-emerald-400">❯</span>
              <input
                ref={inputRef}
                className="min-w-0 flex-1 bg-transparent py-2 font-mono text-xs text-white/90 outline-none placeholder:text-white/25"
                placeholder={`${tool} -F "https://www.youtube.com/watch?v=…"`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onInputKey}
                spellCheck={false}
              />
            </div>
            {running ? (
              <button className="shrink-0 rounded-md bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500" onClick={() => void window.api.console.kill()}>
                Parar
              </button>
            ) : (
              <button className={`${ui.primary} px-4 py-2`} disabled={!text.trim()} onClick={() => void runCmd()}>
                Executar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
