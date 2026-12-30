import { execFile } from 'node:child_process'

// Lista de processos sem usar o WMI. `taskkill` e `tasklist` dependem dele: com o serviço travado, os dois não respondem.

export interface ProcessInfo {
  pid: number
  ppid: number
  /** Início, em ms (só para comparar entre si); 0 = sem acesso (processo do sistema). */
  start: number
  path: string
}

const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Snap {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PE { public uint size, usage, pid; public IntPtr heap; public uint module, threads, ppid; public int pri; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint p);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PE e);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PE e);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
  public static List<uint[]> All() {
    var r = new List<uint[]>(); var h = CreateToolhelp32Snapshot(2, 0); var e = new PE(); e.size = (uint)Marshal.SizeOf(typeof(PE));
    if (Process32FirstW(h, ref e)) do { r.Add(new[] { e.pid, e.ppid }); } while (Process32NextW(h, ref e));
    CloseHandle(h); return r;
  }
}
'@
$info = @{}
foreach ($p in Get-Process) { $info[[int]$p.Id] = $p }
$out = foreach ($x in [Snap]::All()) {
  $p = $info[[int]$x[0]]; $start = 0
  if ($p -and $p.StartTime) { $start = [long]($p.StartTime.ToFileTimeUtc() / 10000) }
  [pscustomobject]@{ pid = $x[0]; ppid = $x[1]; start = $start; path = [string]$p.Path }
}
ConvertTo-Json -Compress -InputObject @($out)
`

/** Todos os processos; vazio se a consulta falhar. */
export function listProcesses(): Promise<ProcessInfo[]> {
  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64')
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 15_000, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
      (_e, stdout) => {
        try {
          resolve(JSON.parse(stdout) as ProcessInfo[])
        } catch {
          resolve([])
        }
      }
    )
  })
}

/** O Windows reaproveita PIDs: só é filho quem começou depois do pai. */
const isChild = (child: ProcessInfo, parent: ProcessInfo): boolean =>
  child.ppid === parent.pid && child.pid !== parent.pid && child.start > 0 && child.start >= parent.start

/** O processo e todos os descendentes, dos mais novos para os mais velhos. */
export function treeOf(all: ProcessInfo[], pid: number): number[] {
  const root = all.find((p) => p.pid === pid)
  if (!root) return []
  const found = [root]
  for (const parent of found) for (const p of all) if (isChild(p, parent) && !found.includes(p)) found.push(p)
  return found.map((p) => p.pid).reverse()
}

/** Processos deste executável cujo pai já não existe (com os filhos): sobras que ninguém mais controla. */
export function orphansOf(all: ProcessInfo[], exe: string): number[] {
  return all
    .filter((p) => p.path.toLowerCase() === exe.toLowerCase() && !all.some((parent) => isChild(p, parent)))
    .flatMap((p) => treeOf(all, p.pid))
}

export function endProcesses(pids: number[]): void {
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // já terminou, ou é de outro usuário
    }
  }
}
