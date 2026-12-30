import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ dir: '', exec: (_bin: string): object => ({}) }))

vi.mock('../paths', () => ({ binDir: () => h.dir }))
vi.mock('../events', () => ({ broadcast: () => {} }))
vi.mock('../settings/store', () => ({ getSettings: () => ({ ffmpegPath: null, ytdlpChannel: 'stable' }) }))
vi.mock('../runner', () => ({ execCapture: async (bin: string) => ({ code: 0, stdout: '', stderr: '', timedOut: false, ...h.exec(bin) }) }))
vi.mock('./download-file', () => ({ downloadFile: async (_url: string, dest: string) => writeFileSync(dest, 'novo') }))

const { getDepStatus, installDep } = await import('./index')
let exe: string

beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'ytui-deps-'))
  exe = join(h.dir, 'yt-dlp.exe')
  h.exec = () => ({ stdout: '2026.12.12' })
})
afterEach(() => rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

describe('yt-dlp que não responde', () => {
  it.each([
    [1, /WMI do Windows está travado/],
    [0, /Verificar de novo/]
  ])('conta como instalado e diz o motivo (consulta ao WMI: código %i)', async (wmi, reason) => {
    writeFileSync(exe, '')
    h.exec = (bin) => (bin === exe ? { code: null, timedOut: true } : { code: wmi })
    expect(await getDepStatus('yt-dlp')).toMatchObject({ installed: true, unresponsive: true, version: null, error: expect.stringMatching(reason) })
  })
})

describe.runIf(process.platform === 'win32')('instalar com o executável em uso', () => {
  const ping = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'PING.EXE')

  it('encerra a sobra sem dono e substitui', async () => {
    copyFileSync(ping, exe)
    // o cmd termina e deixa o processo órfão
    execFileSync('cmd.exe', ['/c', 'start', '/b', '', exe, '-n', '40', '127.0.0.1'], { stdio: 'ignore', windowsHide: true })
    expect(await installDep('yt-dlp')).toMatchObject({ installed: true })
    expect(readFileSync(exe, 'utf8')).toBe('novo')
  }, 40_000)

  it('não encerra a que tem dono: explica e apaga o download', async () => {
    copyFileSync(ping, exe)
    const owned = spawn(exe, ['-n', '40', '127.0.0.1'], { stdio: 'ignore', windowsHide: true })
    try {
      await expect(installDep('yt-dlp')).rejects.toThrow(/yt-dlp\.exe está em uso\. Pause os downloads/)
      expect(owned.exitCode).toBeNull()
      expect(existsSync(`${exe}.download`)).toBe(false)
    } finally {
      const closed = new Promise((r) => owned.once('close', r))
      owned.kill()
      await closed
    }
  }, 40_000)
})
