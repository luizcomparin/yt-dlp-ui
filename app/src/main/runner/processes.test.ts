import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { endProcesses, listProcesses, orphansOf, treeOf, type ProcessInfo } from './processes'
import { execCapture } from './index'

const p = (pid: number, ppid: number, start: number, path = 'C:\\bin\\yt-dlp.exe'): ProcessInfo => ({ pid, ppid, start, path })

describe('árvore de processos', () => {
  it('descendentes, dos mais novos para os mais velhos; ignora PID reaproveitado', () => {
    const all = [p(1, 0, 10), p(2, 1, 20), p(3, 2, 30), p(4, 1, 5), p(9, 0, 1)]
    expect(treeOf(all, 1)).toEqual([3, 2, 1])
    expect(treeOf(all, 99)).toEqual([])
  })
  it('órfãos: só os deste executável sem pai vivo, com os filhos', () => {
    const app = p(100, 0, 1, 'C:\\app.exe')
    const all = [app, p(1, 100, 10), p(2, 1, 11), p(5, 77, 10), p(6, 5, 12, 'C:\\deno.exe'), p(7, 78, 10, 'C:\\outro\\yt-dlp.exe')]
    expect(orphansOf(all, 'c:\\BIN\\yt-dlp.exe')).toEqual([6, 5])
  })
})

describe.runIf(process.platform === 'win32')('processos de verdade', () => {
  it('lista e encerra pai e filho sem o taskkill', async () => {
    const child = spawn('cmd.exe', ['/c', 'ping -n 40 127.0.0.1 >nul'], { windowsHide: true })
    await once(child, 'spawn')
    await new Promise((r) => setTimeout(r, 500))
    const tree = treeOf(await listProcesses(), child.pid!)
    expect(tree.length).toBeGreaterThanOrEqual(2)
    expect(tree.at(-1)).toBe(child.pid)
    const closed = once(child, 'close')
    endProcesses(tree)
    await closed
    const left = (await listProcesses()).map((x) => x.pid)
    expect(tree.filter((pid) => left.includes(pid))).toEqual([])
  }, 35_000)

  it('execCapture encerra e avisa quando o tempo acaba', async () => {
    const r = await execCapture('cmd.exe', ['/c', 'ping -n 40 127.0.0.1 >nul'], 500)
    expect(r).toMatchObject({ code: null, timedOut: true })
  }, 35_000)
})
