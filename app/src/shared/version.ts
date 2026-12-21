// Comparação de versões do app (aviso de versão nova). Ver docs/modulos/update.md

interface ParsedVersion {
  nums: number[]
  /** Sufixo depois do "-" (ex.: "beta.1"); vazio = versão final. */
  pre: string
}

/** Lê "v1.2.3", "1.2.3" ou "1.2.3-beta.1". Retorna null se não for uma versão. */
export function parseVersion(v: string): ParsedVersion | null {
  const m = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?$/.exec(v.trim())
  if (!m) return null
  return { nums: m[1].split('.').map(Number), pre: m[2] ?? '' }
}

/**
 * Compara duas versões: < 0 se `a` é mais antiga, 0 se iguais, > 0 se `a` é mais nova.
 * Partes ausentes valem 0 ("1.2" = "1.2.0"). Uma pré-versão é mais antiga que a final ("1.0.0-beta" < "1.0.0").
 * Versões inválidas são tratadas como iguais (nunca geram aviso).
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  if (!pa || !pb) return 0
  const len = Math.max(pa.nums.length, pb.nums.length)
  for (let i = 0; i < len; i++) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0)
    if (d !== 0) return d
  }
  if (pa.pre === pb.pre) return 0
  if (!pa.pre) return 1
  if (!pb.pre) return -1
  return pa.pre.localeCompare(pb.pre, 'en', { numeric: true })
}

/** `latest` é mais nova que `current`. */
export function isNewer(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0
}
