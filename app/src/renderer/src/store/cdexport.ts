import { create } from 'zustand'
import type { CdEvent, CdExportOptions, CdExportState, CdScanResult, CdSourceTrack } from '@shared/ipc'
import { DEFAULT_CD_OPTIONS, planExport } from '@shared/cdexport'
import { usePlaylist } from './playlist'
import { useSettings } from './settings'
import { currentOrderedTracks } from './useVisibleTracks'

// Estado da tela "CD / MP3" (F7). A exportação roda no main; aqui ficam a origem, a escolha das
// faixas, os cortes manuais entre discos e as opções (lembradas no localStorage).

const OPTIONS_KEY = 'cd.options'

function loadOptions(): CdExportOptions {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY)
    return raw ? { ...DEFAULT_CD_OPTIONS, ...(JSON.parse(raw) as Partial<CdExportOptions>) } : DEFAULT_CD_OPTIONS
  } catch {
    return DEFAULT_CD_OPTIONS
  }
}

/** Junta pasta + nome com o separador que a pasta já usa. */
export const joinPath = (dir: string, name: string): string => {
  const sepChar = dir.includes('\\') || !dir.includes('/') ? '\\' : '/'
  return dir.endsWith(sepChar) ? dir + name : dir + sepChar + name
}

const lastSegment = (dir: string): string => dir.split(/[\\/]/).filter(Boolean).pop() ?? 'Export'

const cleanError = (e: unknown): string => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export type CdSource = 'playlist' | 'folder'

interface CdState {
  source: CdSource
  /** Pasta lida (origem "pasta") ou pasta de destino da playlist (origem "playlist"). */
  sourceDir: string | null
  recursive: boolean
  /** Faixas com arquivo, na ordem da origem (ordem escolhida da playlist ou nome do arquivo). */
  tracks: CdSourceTrack[]
  /** Faixas da playlist sem arquivo baixado. */
  missing: number
  unreadable: string[]
  loading: boolean
  error: string | null
  /** Faixas incluídas no CD (key → bool). Padrão: todas. */
  included: Record<string, boolean>
  /** Faixas que começam um disco novo (ajuste manual). */
  cuts: Record<string, true>
  options: CdExportOptions
  /** Pasta onde o export é criado; null = "<origem>/CD export". */
  baseDir: string | null
  name: string
  exportState: CdExportState | null

  loadPlaylist(): Promise<void>
  /** Passa a origem para "pasta" (lista vazia até escolher a pasta). */
  useFolderSource(): void
  scanFolder(dir: string, recursive: boolean): Promise<void>
  setOptions(patch: Partial<CdExportOptions>): void
  setIncluded(keys: string[], value: boolean): void
  toggleCut(key: string): void
  clearCuts(): void
  setBaseDir(dir: string | null): void
  setName(name: string): void
  startExport(): Promise<void>
  cancelExport(): Promise<void>
  refreshState(): Promise<void>
  applyEvent(e: CdEvent): void
}

/** Faixas incluídas, na ordem da origem. */
export const chosenTracks = (s: Pick<CdState, 'tracks' | 'included'>): CdSourceTrack[] => s.tracks.filter((t) => s.included[t.key])

export const effectiveBaseDir = (s: Pick<CdState, 'baseDir' | 'sourceDir'>): string | null =>
  s.baseDir ?? (s.sourceDir ? joinPath(s.sourceDir, 'CD export') : null)

export const useCd = create<CdState>((set, get) => {
  /** Aplica a leitura. Faixas que já estavam na lista mantêm a escolha (incluída) e os cortes; novas entram incluídas. */
  const applyResult = (res: CdScanResult, extra: Partial<CdState>): void =>
    set((s) => ({
      tracks: res.tracks,
      unreadable: res.unreadable,
      included: Object.fromEntries(res.tracks.map((t) => [t.key, s.included[t.key] ?? true])),
      cuts: Object.fromEntries(res.tracks.filter((t) => s.cuts[t.key]).map((t) => [t.key, true as const])),
      loading: false,
      error: null,
      ...extra
    }))

  return {
    source: 'playlist',
    sourceDir: null,
    recursive: false,
    tracks: [],
    missing: 0,
    unreadable: [],
    loading: false,
    error: null,
    included: {},
    cuts: {},
    options: loadOptions(),
    baseDir: null,
    name: '',
    exportState: null,

    loadPlaylist: async () => {
      const playlist = usePlaylist.getState().playlist
      const outputDir = useSettings.getState().settings?.outputDir ?? (await window.api.settings.get()).outputDir
      // reler a mesma origem mantém o nome digitado
      const keepName = get().source === 'playlist' && get().sourceDir === outputDir && !!get().name
      set({ source: 'playlist', sourceDir: outputDir, loading: true, error: null })
      if (!playlist) {
        set({ tracks: [], missing: 0, unreadable: [], included: {}, cuts: {}, loading: false, name: '' })
        return
      }
      // a ordem escolhida na tabela (preset ou personalizada), sem filtros
      const items = currentOrderedTracks().map((t) => ({
        key: t.rowId, videoId: t.videoId, title: t.title, channel: t.channel, duration: t.duration
      }))
      try {
        const res = await window.api.cd.resolvePlaylist(outputDir, items)
        applyResult(res, { missing: items.length - res.tracks.length - res.unreadable.length, name: keepName ? get().name : playlist.title })
      } catch (e) {
        set({ loading: false, error: cleanError(e) })
      }
    },

    useFolderSource: () => {
      if (get().source === 'folder') return
      set({ source: 'folder', sourceDir: null, tracks: [], missing: 0, unreadable: [], included: {}, cuts: {}, error: null, loading: false, name: '' })
    },

    scanFolder: async (dir, recursive) => {
      const keepName = get().source === 'folder' && get().sourceDir === dir && !!get().name
      set({ source: 'folder', sourceDir: dir, recursive, loading: true, error: null })
      try {
        const res = await window.api.cd.scanFolder(dir, recursive)
        applyResult(res, { missing: 0, name: keepName ? get().name : lastSegment(dir) })
      } catch (e) {
        set({ loading: false, error: cleanError(e), tracks: [], included: {}, cuts: {} })
      }
    },

    setOptions: (patch) => {
      const options = { ...get().options, ...patch }
      try {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify(options))
      } catch {
        // só em memória
      }
      set({ options })
    },

    setIncluded: (keys, value) =>
      set((s) => {
        const included = { ...s.included }
        for (const k of keys) included[k] = value
        return { included }
      }),

    toggleCut: (key) =>
      set((s) => {
        const cuts = { ...s.cuts }
        if (cuts[key]) delete cuts[key]
        else cuts[key] = true
        return { cuts }
      }),

    clearCuts: () => set({ cuts: {} }),
    setBaseDir: (baseDir) => set({ baseDir }),
    setName: (name) => set({ name }),

    startExport: async () => {
      const s = get()
      const tracks = chosenTracks(s)
      const baseDir = effectiveBaseDir(s)
      if (!baseDir) return
      const plans = planExport(tracks, s.options, new Set(Object.keys(s.cuts)))
      set({ error: null })
      try {
        await window.api.cd.start({
          baseDir,
          name: s.name.trim() || 'Export',
          options: s.options,
          tracks,
          plans: { mp3: plans.mp3?.map((d) => d.keys) ?? null, audio: plans.audio?.map((d) => d.keys) ?? null }
        })
      } catch (e) {
        set({ error: cleanError(e) })
      }
    },

    cancelExport: () => window.api.cd.cancel(),

    refreshState: async () => set({ exportState: await window.api.cd.state() }),

    applyEvent: (e) =>
      set((s) => {
        if (e.type === 'state') return { exportState: e.state }
        if (!s.exportState) return {}
        const changed = new Map(e.items.map((it) => [it.id, it]))
        return { exportState: { ...s.exportState, items: s.exportState.items.map((it) => changed.get(it.id) ?? it) } }
      })
  }
})

export function bindCdEvents(): () => void {
  return window.api.cd.onEvent((e) => useCd.getState().applyEvent(e))
}
