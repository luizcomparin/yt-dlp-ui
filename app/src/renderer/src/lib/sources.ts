import type { PlaylistInfo, Track } from '@shared/ipc'

// Lista com várias fontes (links carregados um após o outro, somando faixas).
// Funções puras usadas pelo store da playlist.

/** Um link carregado na lista. `playlist` chega com o 1º evento do carregamento. */
export interface Source {
  url: string
  playlist: PlaylistInfo | null
}

/** Resumo da lista para títulos (M3U, CD, CSV, cabeçalho): a própria playlist, ou "A + N outras". */
export function summarize(sources: Source[]): PlaylistInfo | null {
  const loaded = sources.flatMap((s) => (s.playlist ? [s.playlist] : []))
  if (loaded.length <= 1) return loaded[0] ?? null
  const others = loaded.length - 1
  return {
    id: loaded[0].id,
    url: loaded[0].url,
    title: `${loaded[0].title} + ${others} ${others === 1 ? 'outra' : 'outras'}`,
    channel: null,
    count: loaded.reduce((n, p) => n + (p.count ?? 0), 0),
    isSingleVideo: false
  }
}

/**
 * Ordem da lista: as faixas de cada fonte, na ordem em que as fontes foram adicionadas.
 * A fonte `url` passa a ter `rows` (lista final da listagem); as outras mantêm a ordem atual.
 */
export function rebuildOrder(
  sources: Source[],
  order: string[],
  rowSource: Record<string, string>,
  url: string,
  rows: string[]
): string[] {
  const out: string[] = []
  for (const s of sources) {
    if (s.url === url) out.push(...rows)
    else for (const id of order) if (rowSource[id] === s.url) out.push(id)
  }
  return out
}

/** `index` de cada faixa = posição na lista toda (1-based); muta `tracks` (passe uma cópia). */
export function reindex(tracks: Record<string, Track>, order: string[]): void {
  order.forEach((id, i) => {
    const t = tracks[id]
    if (t && t.index !== i + 1) tracks[id] = { ...t, index: i + 1 }
  })
}

/** Remove as faixas de uma fonte (e o que é só delas) dos mapas por rowId; devolve cópias. */
export function withoutRows<T>(map: Record<string, T>, ids: ReadonlySet<string>): Record<string, T> {
  const out: Record<string, T> = {}
  for (const [k, v] of Object.entries(map)) if (!ids.has(k)) out[k] = v
  return out
}
