import type { AvailabilityFilter } from '@shared/tracks'
import { usePlaylist } from './playlist'

// Sessão da interface: reabrir o app "de onde parou".
// Guardado no localStorage da janela (estado só de UI; os dados de verdade estão no SQLite):
//  - ui.session           → links da lista, ordenação, filtro "Exibir", busca
//  - ui.sel:<url>         → seleção, formatos escolhidos e faixas excluídas daquela playlist
//  - ui.scroll:<url>      → posição de rolagem da tabela (url do 1º link da lista)
//  - ui.order:<urls>      → ordem "Personalizada" (rowIds) da lista (links separados por \n; um link = a própria url)

const SESSION_KEY = 'ui.session'
const selKey = (url: string): string => `ui.sel:${url}`
export const scrollKey = (url: string): string => `ui.scroll:${url}`
const orderKey = (url: string): string => `ui.order:${url}`

interface Session {
  /** Links da lista, na ordem em que entraram. */
  urls?: string[]
  /** Formato antigo (uma playlist só). */
  url?: string
  sortId: string
  availabilityFilter: AvailabilityFilter
  filterText: string
}

interface SavedSelection {
  /** rowIds marcados / desmarcados explicitamente (faixas ausentes seguem a regra padrão). */
  on: string[]
  off: string[]
  formatOverride: Record<string, string>
  /** rowIds excluídos da lista pelo usuário. */
  removed?: string[]
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // armazenamento indisponível/cheio: segue sem lembrar
  }
}

export function readNumber(key: string): number | null {
  const n = read<number>(key)
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

export const writeNumber = (key: string, n: number): void => write(key, n)

/** Seleção salva de uma playlist (usada pelo `load` antes das faixas chegarem). */
export function savedSelection(url: string): { selected: Record<string, boolean>; formatOverride: Record<string, string>; removed: string[] } | null {
  const s = read<SavedSelection>(selKey(url))
  if (!s) return null
  const selected: Record<string, boolean> = {}
  for (const id of s.on ?? []) selected[id] = true
  for (const id of s.off ?? []) selected[id] = false
  return { selected, formatOverride: s.formatOverride ?? {}, removed: s.removed ?? [] }
}

/** A sessão salva do link tem faixas excluídas (para gravar a lista vazia depois de "restaurar"). */
const savedHasRemoved = (url: string): boolean => (read<SavedSelection>(selKey(url))?.removed?.length ?? 0) > 0

/** Ordem "Personalizada" salva de uma playlist, ou null. */
export function savedCustomOrder(url: string): string[] | null {
  const o = read<string[]>(orderKey(url))
  return Array.isArray(o) && o.length ? o : null
}

/** Links da lista (os que já entraram e os que esperam a vez), na ordem. */
const listUrls = (st: ReturnType<typeof usePlaylist.getState>): string[] => [
  ...new Set([...st.sources.map((x) => x.url), ...(st.loadingUrl ? [st.loadingUrl] : []), ...st.pending.map((p) => p.url)])
]

/** Chave da ordem manual da lista: o próprio link quando há um só (compatível com versões anteriores). */
const listOrderKey = (urls: string[]): string => orderKey(urls.join('\n'))

/** Último link aberto (para preencher o campo do cabeçalho). */
export const lastUrl = (): string => {
  const s = read<Session>(SESSION_KEY)
  return s?.urls?.at(-1) ?? s?.url ?? ''
}

/**
 * Restaura a sessão e passa a salvá-la a cada mudança (com debounce).
 * Chamar uma vez no startup, depois que o store existir.
 */
export function startSession(): void {
  const s = read<Session>(SESSION_KEY)
  const store = usePlaylist.getState()
  if (s) {
    const urls = s.urls ?? (s.url ? [s.url] : [])
    const customOrder = urls.length ? read<string[]>(listOrderKey(urls)) : null
    usePlaylist.setState({
      sortId: s.sortId ?? store.sortId,
      availabilityFilter: s.availabilityFilter ?? store.availabilityFilter,
      filterText: s.filterText ?? '',
      customOrder: Array.isArray(customOrder) && customOrder.length ? customOrder : null
    })
    usePlaylist.getState().restore(urls)
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  usePlaylist.subscribe((st, prev) => {
    const changed =
      st.sources !== prev.sources ||
      st.pending !== prev.pending ||
      st.sortId !== prev.sortId ||
      st.availabilityFilter !== prev.availabilityFilter ||
      st.filterText !== prev.filterText ||
      st.selected !== prev.selected ||
      st.formatOverride !== prev.formatOverride ||
      st.removed !== prev.removed ||
      st.customOrder !== prev.customOrder
    if (!changed) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      const cur = usePlaylist.getState()
      const urls = listUrls(cur)
      write(SESSION_KEY, { urls, sortId: cur.sortId, availabilityFilter: cur.availabilityFilter, filterText: cur.filterText } satisfies Session)
      // só salva a seleção depois que a lista tem faixas (evita gravar vazio durante o carregamento)
      if (!cur.order.length && !Object.keys(cur.removed).length) return
      // seleção e formatos ficam guardados por link (reabrir o link depois, sozinho ou com outros, recupera)
      for (const src of cur.sources) {
        const on: string[] = []
        const off: string[] = []
        const formatOverride: Record<string, string> = {}
        for (const id of cur.order) {
          if (cur.rowSource[id] !== src.url) continue
          if (id in cur.selected) (cur.selected[id] ? on : off).push(id)
          if (cur.formatOverride[id]) formatOverride[id] = cur.formatOverride[id]
        }
        const removed = Object.keys(cur.removed).filter((id) => cur.removed[id] === src.url)
        // "restaurar" esvazia `removed`: grava mesmo sem seleção, para a lista vazia substituir a salva
        if (on.length || off.length || removed.length || savedHasRemoved(src.url)) write(selKey(src.url), { on, off, formatOverride, removed } satisfies SavedSelection)
      }
      if (cur.customOrder) write(listOrderKey(urls), cur.customOrder)
    }, 500)
  })
}
