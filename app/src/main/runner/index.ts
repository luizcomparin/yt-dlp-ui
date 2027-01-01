import { spawn, execFile } from 'node:child_process'
import { LineSplitter } from './lines'
import { endProcesses, listProcesses, treeOf } from './processes'

export interface RunOptions {
  cwd?: string
  env?: Record<string, string>
  onStdout?: (line: string) => void
  onStderr?: (line: string) => void
}

export interface RunResult {
  code: number | null
  /** true se o processo foi encerrado via `kill()`. */
  killed: boolean
}

export interface RunHandle {
  pid: number | undefined
  done: Promise<RunResult>
  /** Mata o processo e toda a árvore de filhos (ffmpeg, deno…). */
  kill(): Promise<void>
}

/** Ambiente para os subprocessos: força UTF-8 no Python (yt-dlp) e limpa variáveis do Electron. */
export function childEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

/** Processos em andamento com `--cookies`: ao terminar, o yt-dlp regrava o arquivo de cookies. */
let withCookies = 0
export const cookiesInUse = (): boolean => withCookies > 0

/** Executa um binário lendo stdout/stderr linha a linha. */
export function run(bin: string, args: string[], opts: RunOptions = {}): RunHandle {
  const child = spawn(bin, args, {
    cwd: opts.cwd,
    env: childEnv(opts.env),
    windowsHide: true
  })

  const usesCookies = args.includes('--cookies')
  if (usesCookies) withCookies++

  let killed = false
  const out = new LineSplitter((l) => opts.onStdout?.(l))
  const err = new LineSplitter((l) => opts.onStderr?.(l))
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (c: string) => out.push(c))
  child.stderr.on('data', (c: string) => err.push(c))

  const done = new Promise<RunResult>((resolve) => {
    child.on('error', (e) => {
      opts.onStderr?.(`[runner] falha ao iniciar ${bin}: ${e.message}`)
      resolve({ code: null, killed })
    })
    child.on('close', (code) => {
      out.flush()
      err.flush()
      resolve({ code, killed })
    })
  })

  if (usesCookies) void done.then(() => withCookies--)

  return {
    pid: child.pid,
    done,
    kill: async () => {
      if (child.exitCode !== null || child.pid === undefined) return
      killed = true
      await killTree(child.pid)
    }
  }
}

/** O taskkill já travou nesta sessão: não espera por ele de novo. */
let taskkillHangs = false

/**
 * Mata um processo e todos os descendentes.
 * No Windows, matar só o pai deixa filhos órfãos (ex.: ffmpeg continua rodando),
 * por isso usamos `taskkill /T /F`. Ele depende do WMI: se não responder, a árvore é encerrada sem ele.
 */
export async function killTree(pid: number): Promise<void> {
  if (process.platform !== 'win32') return endProcesses([pid])
  if (!taskkillHangs) {
    taskkillHangs = await new Promise<boolean>((resolve) => {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, (e) => resolve(!!e?.killed))
    })
    if (!taskkillHangs) return
  }
  const tree = treeOf(await listProcesses(), pid)
  endProcesses(tree.length ? tree : [pid])
}

/** Executa e devolve a saída completa (para comandos curtos como `--version`). No tempo limite, encerra a árvore toda. */
export function execCapture(
  bin: string,
  args: string[],
  timeoutMs = 20000
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    let timedOut = false
    const child = execFile(
      bin,
      args,
      { env: childEnv(), windowsHide: true, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        clearTimeout(timer)
        const code = error ? (typeof error.code === 'number' ? error.code : null) : 0
        resolve({ code: timedOut ? null : code, stdout, stderr, timedOut })
      }
    )
    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid === undefined) return
      void killTree(child.pid).then(() => {
        // um filho que sobrasse manteria a saída aberta, e a resposta nunca viria
        child.stdout?.destroy()
        child.stderr?.destroy()
      })
    }, timeoutMs)
  })
}
