import { create } from 'zustand'
import type { DownloadedFormat, MediaKind, PlaylistEvent, PlaylistInfo, Track } from '@shared/ipc'
import { choiceKind, hasFormat, mediaKey, planDownload, toEnqueue } from '@shared/media'
import { CUSTOM_SORT_ID, isUnavailable, moveToPosition, SORT_PRESETS, type AvailabilityFilter } from '@shared/tracks'
import { nameKey } from '@shared/duplicates'
import { fileTitle, siteOfUrl, type Site } from '@shared/sites'
import { dropRows, rebuildOrder, reindex, summarize, withoutRows, type Source } from '@renderer/lib/sources'
import { savedCustomOrder, savedSelection } from './session'
import { mediaDefaultsOf, useSettings } from './settings'

export { isUnavailable }
export type { Source }

/** Link esperando a vez de carregar (um carregamento por vez). */
interface PendingLoad {
  url: string
  refresh: boolean
  /** Automático (restaurar sessão, retomar, "atualizar tudo"): não limpa busca, avisos nem ordem. */
  quiet: boolean
  /** Só o cache, sem consultar o YouTube (restaurar sessão). */
  cacheOnly?: boolean
}

/** Link que não carregou; fica na tela até tentar de novo ou dispensar. */
export interface FailedLoad {
  url: string
  refresh: boolean
  title: string | null
  message: string
  /** Texto bruto do yt-dlp. */
  detail?: string
}

interface PlaylistState {
  loadId: string | null
  /**
   * Links carregados, na ordem em que entraram. Carregar um link novo SOMA as faixas dele à lista;
   * carregar um link que já está nela atualiza só as faixas dele.
   */
  sources: Source[]
  /** Resumo da lista para títulos (a playlist, ou "A + N outras"); derivado de `sources`. */
  playlist: PlaylistInfo | null
  /** rowId → url da fonte que trouxe a faixa (a 1ª, se o mesmo vídeo vier em duas). */
  rowSource: Record<string, string>
  /** Fonte sendo carregada agora (null = nenhuma). */
  loadingUrl: string | null
  loadingRefresh: boolean
  pending: PendingLoad[]
  failed: FailedLoad[]
  /**
   * Sites que bloquearam temporariamente (429), com o texto para a UI. Os links deles ficam em `pending`
   * sem consultar o site (insistir prolonga o bloqueio) até "tentar de novo" ou um Carregar à mão.
   */
  blocked: Partial<Record<Site, string>>
  tracks: Record<string, Track>
  /** rowIds (vídeo original de cada linha): fonte por fonte, cada uma na ordem da playlist. */
  order: string[]
  status: 'idle' | 'listing' | 'enriching' | 'ready'
  enrich: { done: number; total: number } | null
  warnings: string[]
  /** Texto técnico (bruto do yt-dlp) dos avisos. Fica recolhido na UI. */
  details: string[]

  // ---- visão (fase 3) ----
  /** id de SORT_PRESETS (R4). Também define a ordem de download. */
  sortId: string
  /** Ordem manual (rowIds) da opção "Personalizada"; null = ainda não montada para esta playlist. */
  customOrder: string[] | null
  filterText: string
  /** Filtro R6: exibir privados/removidos/indisponíveis. */
  availabilityFilter: AvailabilityFilter
  /** Seleção para download (rowId → true). */
  selected: Record<string, boolean>
  /**
   * Escolha de formato por faixa (rowId → escolha): format_id exato (select da linha) ou regra
   * aplicada à seleção ("rule:video:720"…). Ver shared/media.ts.
   */
  formatOverride: Record<string, string>
  /**
   * Faixas excluídas da lista pelo usuário (rowId → url do link de onde vieram). Recarregar o link
   * não as traz de volta; ficam lembradas por link na sessão. Arquivos e fila não mudam.
   */
  removed: Record<string, string>
  lastClicked: string | null
  /** Já baixados na pasta de destino atual (download archives, R9), por `mediaKey` (áudio: id; vídeo: "video:" + id). */
  archived: Record<string, true>
  /** Formatos em que cada vídeo foi baixado nessa pasta (`mediaKey`); ausente = não se sabe. */
  formats: Record<string, DownloadedFormat[]>
  /** Arquivos de mídia da pasta por chave de nome (duplicadas por nome, R14); vídeos com "video:". */
  fileKeys: Record<string, string>
  /** Baixadas pelo app em outra pasta (`mediaKey` → pasta). */
  elsewhere: Record<string, string>

  /**
   * Adiciona o link à lista (ou atualiza, se já estiver nela). Com outro carregando, entra na espera.
   * `auto`: link copiado, sem clique; respeita o bloqueio do site em vez de tentar de novo.
   */
  load(url: string, refresh?: boolean, auto?: boolean): Promise<void>
  /** Restaura a sessão: carrega os links em sequência, só do cache, sem limpar busca/ordem restauradas. */
  restore(urls: string[]): void
  /** Recarrega todas as fontes ignorando o cache. */
  refreshAll(): void
  /** Tenta de novo os links que falharam e os segurados por bloqueio. */
  retryFailed(): void
  /** Descarta os links que falharam e os segurados por bloqueio. */
  dismissFailed(): void
  /**
   * Busca os formatos de vídeo das faixas do cache antigo (enriquecidas antes de o app guardar vídeo).
   * Recarrega só os links com faixas assim; com o tipo Vídeo nas configurações, o main enriquece só elas.
   */
  fetchVideoInfo(): void
  /** Para o carregamento atual e descarta os que estavam esperando. */
  cancel(): Promise<void>
  /** Tira um link (e as faixas que vieram dele) da lista. */
  removeSource(url: string): Promise<void>
  /** Esvazia a lista. */
  clear(): Promise<void>
  /** Exclui faixas da lista (arquivos baixados e fila não mudam). */
  removeTracks(rowIds: string[]): void
  /** Traz de volta as faixas excluídas (recarrega os links delas do cache, sem consultar o YouTube). */
  restoreRemoved(): void
  applyEvent(e: PlaylistEvent): void

  setSort(id: string): void
  /**
   * Move a faixa para a posição dada (1 = primeira) a partir da ordem exibida (`currentIds`, sem filtros),
   * e passa a ordenação para "Personalizada".
   */
  moveTrack(rowId: string, position: number, currentIds: string[]): void
  setFilterText(text: string): void
  setAvailabilityFilter(f: AvailabilityFilter): void
  /** Alterna uma faixa; com shift, aplica o mesmo valor ao intervalo desde o último clique (na ordem visível). */
  toggle(videoId: string, shift: boolean, visible: string[]): void
  setSelected(ids: string[], value: boolean): void
  invertSelection(ids: string[]): void
  /** Escolha de formato de uma ou várias faixas; `null` volta ao padrão. A UI usa `changeFormats` (store/queue), que atualiza a fila junto. */
  setFormatOverrides(rowIds: string[], choice: string | null): void
  /** Relê archive, arquivos da pasta e downloads em outras pastas (ao trocar de pasta, carregar playlist ou terminar downloads). */
  refreshFolder(outputDir: string): Promise<void>
  markArchived(ids: string[], media: MediaKind, formats: DownloadedFormat[]): void
  /** Substitui uma linha (após substituir/desfazer substituição). */
  setRow(t: Track): void
  /** Linha com a janela "substituir" aberta. */
  replacing: string | null
  setReplacing(rowId: string | null): void
}

/** Arquivo da pasta com o mesmo nome do título e do mesmo tipo (possível duplicada, R14), ou null. */
export const fileMatch = (t: Track, fileKeys: Record<string, string>, media: MediaKind = 'audio'): string | null =>
  fileKeys[mediaKey(media, nameKey(fileTitle(t.videoId, t.title)))] ?? null

type FolderMarks = Pick<PlaylistState, 'archived' | 'formats' | 'fileKeys' | 'formatOverride'>

/** Tipo (áudio/vídeo) que a linha vai baixar: escolha da linha ou padrão das configurações. */
export const rowMedia = (t: Track, s: Pick<PlaylistState, 'formatOverride'>): MediaKind =>
  choiceKind(t, mediaDefaultsOf(useSettings.getState().settings), s.formatOverride[t.rowId])

/**
 * A faixa na pasta de destino, no tipo (áudio/vídeo) que a linha vai baixar:
 * - downloaded: baixada pelo app no formato pedido (ou em formato desconhecido)
 * - other-format: baixada pelo app em outro formato ou qualidade; conta como não baixada
 * - same-name: há um arquivo com o mesmo nome (R14)
 */
export type FolderState = 'none' | 'downloaded' | 'other-format' | 'same-name'

export function folderState(t: Track, s: FolderMarks): FolderState {
  const media = rowMedia(t, s)
  const key = mediaKey(media, t.videoId)
  if (!s.archived[key]) return fileMatch(t, s.fileKeys, media) ? 'same-name' : 'none'
  const have = s.formats[key]
  if (!have?.length) return 'downloaded'
  const plan = toEnqueue(planDownload(t, mediaDefaultsOf(useSettings.getState().settings), s.formatOverride[t.rowId]))
  return hasFormat(plan, have) ? 'downloaded' : 'other-format'
}

/** Faixa disponível do cache antigo, sem os formatos de vídeo. */
export const missingVideoInfo = (t: Track): boolean => t.videoFormats == null && t.enrichedAt != null && t.availability === 'available'

/** Seleção padrão de uma faixa nova: disponível e ainda não presente na pasta (em nenhum formato: trocar é escolha do usuário). */
const defaultSelected = (t: Track, s: FolderMarks): boolean => !isUnavailable(t.availability) && folderState(t, s) === 'none'

const cleanError = (e: unknown): string =>
  (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** Id da playlist de origem de uma linha (para a fila e "substituir"). */
export const playlistIdOf = (s: Pick<PlaylistState, 'sources' | 'rowSource'>, rowId: string): string | null =>
  s.sources.find((x) => x.url === s.rowSource[rowId])?.playlist?.id ?? null

const withSources = (sources: Source[]): Pick<PlaylistState, 'sources' | 'playlist'> => ({ sources, playlist: summarize(sources) })

/** Link em espera porque o site bloqueou. O que já está na lista e só precisa do cache pode seguir. */
export const isHeld = (s: Pick<PlaylistState, 'blocked' | 'sources'>, p: PendingLoad): boolean =>
  !!s.blocked[siteOfUrl(p.url)] && !(p.cacheOnly && s.sources.some((x) => x.url === p.url && x.playlist))

/** Retomada automática de enriquecimento: dá a vez aos links pedidos pelo usuário. */
const isResume = (p: PendingLoad): boolean => p.quiet && !p.cacheOnly

const addFailed = (s: PlaylistState, f: FailedLoad): Pick<PlaylistState, 'failed'> => ({ failed: [...s.failed.filter((x) => x.url !== f.url), f] })

/** Carregamentos cancelados/encerrados: eventos atrasados deles são ignorados. */
const dead = new Set<string>()

export const usePlaylist = create<PlaylistState>((set, get) => {
  /** Parando o enriquecimento atual para dar a vez a outro link: quem chegar agora só entra na espera. */
  let interrupting = false
  /** Número do último carregamento iniciado. */
  let startSeq = 0

  /** Tira a fonte da lista se ela não trouxe nenhuma faixa (erro ou parada antes de listar). */
  const dropIfEmpty = (s: PlaylistState, url: string | null): Partial<PlaylistState> =>
    url && !Object.values(s.rowSource).includes(url) ? withSources(s.sources.filter((x) => x.url !== url)) : {}

  /** Começa o próximo link da espera, se nada estiver carregando. Único lugar que inicia carregamentos. */
  const pump = (chained = false): void => {
    const s = get()
    if (s.loadingUrl || interrupting) return
    const next = s.pending.find((p) => !isHeld(s, p))
    if (!next) {
      set({ status: s.order.length ? 'ready' : 'idle' })
      return
    }
    set({ pending: s.pending.filter((p) => p !== next) })
    void start(next, chained)
  }

  /** Encerra o carregamento atual (terminou, falhou ou foi parado) e começa o próximo da espera. */
  const finish = (patch: Partial<PlaylistState> = {}): void => {
    const { loadId } = get()
    if (loadId) dead.add(loadId)
    set((s) => ({ ...dropIfEmpty(s, s.loadingUrl), loadId: null, loadingUrl: null, enrich: null, ...patch }))
    pump(true)
  }

  const stopCurrent = async (): Promise<void> => {
    const { loadId } = get()
    const seq = startSeq
    if (loadId) dead.add(loadId)
    await window.api.playlist.cancel()
    if (seq !== startSeq) return // outro carregamento já começou enquanto este era parado
    set((s) => ({ ...dropIfEmpty(s, s.loadingUrl), loadId: null, loadingUrl: null, enrich: null }))
  }

  /** Acrescenta à espera os links que ainda não estão nela. */
  const enqueue = (loads: PendingLoad[]): void => {
    set((s) => ({ pending: [...s.pending, ...loads.filter((l) => !s.pending.some((p) => p.url === l.url))] }))
    pump()
  }

  /** `chained` = veio da espera: mantém avisos/erros dos links anteriores na tela. */
  const start = async ({ url, refresh, quiet, cacheOnly }: PendingLoad, chained = false): Promise<void> => {
    startSeq++
    const s = get()
    const existing = s.sources.some((x) => x.url === url)
    const first = s.sources.length === 0
    // link novo: começa da seleção/formatos salvos dele (sessão anterior); o que já está na lista prevalece
    const saved = existing ? null : savedSelection(url)
    set({
      loadingUrl: url, loadingRefresh: refresh, status: 'listing', enrich: null, loadId: null,
      failed: s.failed.filter((f) => f.url !== url),
      ...(chained ? {} : { warnings: [], details: [] }),
      ...(existing
        ? {}
        : {
            ...withSources([...s.sources, { url, playlist: null }]),
            selected: { ...saved?.selected, ...s.selected },
            formatOverride: { ...saved?.formatOverride, ...s.formatOverride },
            removed: { ...Object.fromEntries((saved?.removed ?? []).map((id) => [id, url])), ...s.removed },
            // lista vazia: a ordem manual salva deste link (sem ela, "Personalizada" volta para a ordem da playlist)
            ...(first && !quiet
              ? (() => {
                  const customOrder = savedCustomOrder(url)
                  return { customOrder, lastClicked: null, ...(!customOrder && s.sortId === CUSTOM_SORT_ID ? { sortId: SORT_PRESETS[0].id } : {}) }
                })()
              : {}),
            // link novo adicionado à mão: limpa a busca (as faixas dele poderiam ficar escondidas)
            ...(quiet ? {} : { filterText: '' })
          })
    })
    // o archive precisa estar lido antes das faixas chegarem (define a seleção padrão)
    const outputDir = (await window.api.settings.get()).outputDir
    await get().refreshFolder(outputDir)
    if (get().loadingUrl !== url) return // parado enquanto lia a pasta
    try {
      const { loadId } = await window.api.playlist.load(url, { refresh, cacheOnly })
      if (dead.has(loadId) || get().loadingUrl !== url) return
      // eventos podem ter chegado antes do invoke retornar: adota o loadId deles se já existir
      if (!get().loadId) set({ loadId })
    } catch (e) {
      if (get().loadingUrl === url) finish(addFailed(get(), { url, refresh, title: null, message: cleanError(e) }))
    }
  }

  return {
  loadId: null,
  sources: [],
  playlist: null,
  rowSource: {},
  loadingUrl: null,
  loadingRefresh: false,
  pending: [],
  failed: [],
  blocked: {},
  tracks: {},
  order: [],
  status: 'idle',
  enrich: null,
  warnings: [],
  details: [],
  sortId: SORT_PRESETS[0].id,
  customOrder: null,
  filterText: '',
  availabilityFilter: 'all',
  selected: {},
  formatOverride: {},
  removed: {},
  lastClicked: null,
  archived: {},
  formats: {},
  fileKeys: {},
  elsewhere: {},
  replacing: null,

  load: async (url, refresh = false, auto = false) => {
    if (get().loadingUrl === url) return
    if (auto && get().pending.some((p) => p.url === url)) return
    const item: PendingLoad = { url, refresh, quiet: false }
    set((s) => {
      const { [siteOfUrl(url)]: _, ...others } = s.blocked
      const pending = s.pending.filter((p) => p.url !== url)
      // entra depois dos links pedidos antes e na frente das retomadas de enriquecimento
      const at = pending.findIndex(isResume)
      return {
        pending: at < 0 ? [...pending, item] : [...pending.slice(0, at), item, ...pending.slice(at)],
        failed: s.failed.filter((f) => f.url !== url),
        ...(auto ? {} : { blocked: others }) // pedido à mão: tenta mesmo com o site bloqueado
      }
    })
    const s = get()
    if (s.loadingUrl && s.status === 'enriching' && !interrupting && !isHeld(s, item)) {
      // o enriquecimento pode demorar: interrompe, carrega o novo e depois retoma (só o que falta)
      const resume: PendingLoad = { url: s.loadingUrl, refresh: false, quiet: true }
      const at = s.pending.findIndex(isResume)
      set({ pending: at < 0 ? [...s.pending, resume] : [...s.pending.slice(0, at), resume, ...s.pending.slice(at)] })
      interrupting = true
      try {
        await stopCurrent()
      } finally {
        interrupting = false
      }
    }
    pump()
  },

  restore: (urls) => {
    // só do cache: abrir o app não consulta o YouTube (evita bloqueio); "Carregar"/"atualizar tudo" atualizam
    enqueue(urls.map((url) => ({ url, refresh: false, quiet: true, cacheOnly: true })))
  },

  refreshAll: () => {
    const { sources, loadingUrl } = get()
    if (!sources.length || loadingUrl) return
    const loads = sources.map((x) => ({ url: x.url, refresh: true, quiet: true }))
    set((s) => ({ blocked: {}, pending: [...loads, ...s.pending.filter((p) => !loads.some((l) => l.url === p.url))] }))
    pump()
  },

  retryFailed: () => {
    set({ blocked: {} })
    const loads = get().failed.map((f) => ({ url: f.url, refresh: f.refresh, quiet: true }))
    set({ failed: [] })
    enqueue(loads)
  },

  dismissFailed: () => set((s) => ({ failed: [], pending: s.pending.filter((p) => !isHeld(s, p)) })),

  fetchVideoInfo: () => {
    const s = get()
    const urls = [...new Set(Object.values(s.tracks).filter(missingVideoInfo).map((t) => s.rowSource[t.rowId]).filter(Boolean))]
    const loads = urls.filter((url) => url !== s.loadingUrl).map((url) => ({ url, refresh: false, quiet: true }))
    if (loads.length) enqueue(loads)
  },

  cancel: async () => {
    set({ pending: [] })
    await stopCurrent()
    set((s) => ({ status: s.order.length ? 'ready' : 'idle' }))
  },

  removeSource: async (url) => {
    if (get().loadingUrl === url) await stopCurrent()
    set((s) => {
      const gone = new Set(s.order.filter((id) => s.rowSource[id] === url))
      return {
        ...withSources(s.sources.filter((x) => x.url !== url)),
        pending: s.pending.filter((p) => p.url !== url),
        ...dropRows(s, gone),
        // as excluídas desse link continuam salvas na sessão dele (voltam a valer se o link for adicionado de novo)
        removed: Object.fromEntries(Object.entries(s.removed).filter(([, u]) => u !== url))
      }
    })
    if (!get().loadingUrl) finish(get().sources.length ? {} : { warnings: [], details: [] })
  },

  clear: async () => {
    set({ pending: [], failed: [] })
    if (get().loadingUrl) await stopCurrent()
    set((s) => ({
      ...withSources([]),
      rowSource: {}, tracks: {}, order: [], selected: {}, formatOverride: {}, removed: {}, customOrder: null, lastClicked: null,
      status: 'idle', enrich: null, warnings: [], details: [], filterText: '',
      ...(s.sortId === CUSTOM_SORT_ID ? { sortId: SORT_PRESETS[0].id } : {})
    }))
  },

  removeTracks: (rowIds) =>
    set((s) => {
      const gone = new Set(rowIds.filter((id) => s.rowSource[id]))
      if (!gone.size) return {}
      const removed = { ...s.removed }
      for (const id of gone) removed[id] = s.rowSource[id]
      return {
        ...dropRows(s, gone),
        removed,
        lastClicked: s.lastClicked && gone.has(s.lastClicked) ? null : s.lastClicked,
        replacing: s.replacing && gone.has(s.replacing) ? null : s.replacing
      }
    }),

  restoreRemoved: () => {
    const s = get()
    const urls = [...new Set(Object.values(s.removed))].filter((url) => s.sources.some((x) => x.url === url))
    set({ removed: {} })
    // recarregar do cache traz as faixas de volta, na posição delas na playlist
    // (o link que está carregando agora também entra na espera: o carregamento atual já filtrou as excluídas)
    if (urls.length) enqueue(urls.map((url) => ({ url, refresh: false, quiet: true, cacheOnly: true })))
  },

  applyEvent: (e) => {
    const s0 = get()
    // ignora eventos de carregamentos antigos (parados/encerrados)
    if (dead.has(e.loadId) || !s0.loadingUrl || (s0.loadId && e.loadId !== s0.loadId)) return
    if (e.type === 'enriched' || e.type === 'error') dead.add(e.loadId) // o invoke pode ainda não ter retornado
    if (e.type === 'enriched') return finish()
    if (e.type === 'error') {
      const { loadingUrl: url, loadingRefresh: refresh } = s0
      if (e.rateLimited) {
        // bloqueio: o link volta para o começo da espera, junto com os outros do mesmo site
        return finish({
          blocked: { ...s0.blocked, [siteOfUrl(url)]: e.message },
          pending: [{ url, refresh, quiet: false }, ...s0.pending.filter((p) => p.url !== url)],
          ...(e.detail ? { details: [...s0.details, e.detail] } : {})
        })
      }
      const title = s0.sources.find((x) => x.url === url)?.playlist?.title ?? null
      return finish(addFailed(s0, { url, refresh, title, message: e.message, detail: e.detail }))
    }
    set((s) => {
      const base = s.loadId ? {} : { loadId: e.loadId }
      const src = s.loadingUrl as string
      switch (e.type) {
        case 'info': {
          // o mesmo conteúdo já está na lista por outro link: vira atualização daquela fonte
          const dup = s.sources.find((x) => x.url !== src && x.playlist?.id === e.playlist.id)
          if (dup) return { ...base, ...withSources(s.sources.filter((x) => x.url !== src)), loadingUrl: dup.url }
          return { ...base, ...withSources(s.sources.map((x) => (x.url === src ? { ...x, playlist: e.playlist } : x))) }
        }
        case 'tracks': {
          const tracks = { ...s.tracks }
          const order = [...s.order]
          const selected = { ...s.selected }
          const rowSource = { ...s.rowSource }
          for (const t of e.tracks) {
            // linhas são identificadas por rowId (vídeo original); videoId pode ser o substituto
            if (s.removed[t.rowId]) continue // excluída pelo usuário: recarregar não traz de volta
            const prev = tracks[t.rowId]
            if (prev && rowSource[t.rowId] !== src) continue // já veio de outra fonte da lista: fica lá
            if (!prev) {
              order.push(t.rowId)
              rowSource[t.rowId] = src
              // novas faixas entram selecionadas, exceto indisponíveis e já baixadas
              if (!(t.rowId in selected)) selected[t.rowId] = defaultSelected(t, s)
            } else if (!isUnavailable(prev.availability) && isUnavailable(t.availability)) {
              selected[t.rowId] = false // descobriu-se indisponível no enriquecimento
            }
            // `index` na lista é a posição global (as fontes se somam); a listagem final reorganiza
            tracks[t.rowId] = { ...t, index: prev?.index ?? order.length }
          }
          return { ...base, tracks, order, selected, rowSource }
        }
        case 'listed': {
          // lista final desta fonte: remove faixas do cache que saíram da playlist e reindexa a lista toda
          const rows = e.videoIds.filter((id) => s.tracks[id] && s.rowSource[id] === src)
          const keep = new Set(rows)
          const gone = new Set(s.order.filter((id) => s.rowSource[id] === src && !keep.has(id)))
          const tracks = withoutRows(s.tracks, gone)
          const order = rebuildOrder(s.sources, s.order, s.rowSource, src, rows)
          reindex(tracks, order)
          const allDup = rows.length === 0 && e.videoIds.length > 0
          return {
            ...base, tracks, order, rowSource: withoutRows(s.rowSource, gone), status: 'enriching',
            ...(allDup ? { warnings: [...s.warnings, 'As faixas desse link já estavam na lista (vieram de outro link); nada foi acrescentado.'] } : {})
          }
        }
        case 'enrich-progress':
          return { ...base, enrich: { done: e.done, total: e.total }, status: 'enriching' }
        case 'warning':
          return {
            ...base,
            ...(e.technical ? { details: [...s.details, e.message] } : { warnings: [...s.warnings, e.message] }),
            ...(e.rateLimited ? { blocked: { ...s.blocked, [siteOfUrl(src)]: e.message } } : {})
          }
      }
    })
  },

  setSort: (sortId) => set({ sortId }),
  moveTrack: (rowId, position, currentIds) =>
    set({ customOrder: moveToPosition(currentIds, rowId, position), sortId: CUSTOM_SORT_ID }),
  setFilterText: (filterText) => set({ filterText }),
  setAvailabilityFilter: (availabilityFilter) => set({ availabilityFilter }),

  toggle: (videoId, shift, visible) =>
    set((s) => {
      const value = !s.selected[videoId]
      const selected = { ...s.selected }
      const from = s.lastClicked ? visible.indexOf(s.lastClicked) : -1
      const to = visible.indexOf(videoId)
      if (shift && from >= 0 && to >= 0) {
        const [a, b] = from < to ? [from, to] : [to, from]
        for (let i = a; i <= b; i++) {
          const t = s.tracks[visible[i]]
          if (t && !isUnavailable(t.availability)) selected[visible[i]] = value
        }
      } else {
        selected[videoId] = value
      }
      return { selected, lastClicked: videoId }
    }),

  setSelected: (ids, value) =>
    set((s) => {
      const selected = { ...s.selected }
      for (const id of ids) {
        const t = s.tracks[id]
        selected[id] = value && !!t && !isUnavailable(t.availability)
      }
      return { selected }
    }),

  invertSelection: (ids) =>
    set((s) => {
      const selected = { ...s.selected }
      for (const id of ids) {
        const t = s.tracks[id]
        if (t && !isUnavailable(t.availability)) selected[id] = !selected[id]
      }
      return { selected }
    }),

  refreshFolder: async (outputDir) => {
    // ids dos vídeos efetivos (substitutos incluídos)
    const ids = get().order.map((rowId) => get().tracks[rowId]?.videoId ?? rowId)
    const info = await window.api.library.folderInfo(outputDir, ids)
    set({
      archived: Object.fromEntries(info.archivedIds.map((id) => [id, true as const])),
      formats: info.formats,
      fileKeys: info.fileKeys,
      elsewhere: info.elsewhere
    })
  },

  markArchived: (ids, media, formats) =>
    set((s) => {
      const archived = { ...s.archived }
      const selected = { ...s.selected }
      const done = new Set(ids)
      const known = { ...s.formats }
      for (const id of ids) {
        archived[mediaKey(media, id)] = true
        known[mediaKey(media, id)] = formats
      }
      // baixou: sai da seleção, se a linha baixa esse tipo (a linha pode ter outro rowId se for uma substituição)
      for (const [rowId, t] of Object.entries(s.tracks)) if (done.has(t.videoId) && rowMedia(t, s) === media) selected[rowId] = false
      return { archived, formats: known, selected }
    }),

  setReplacing: (replacing) => set({ replacing }),

  setRow: (t) =>
    set((s) => {
      const formatOverride = { ...s.formatOverride }
      // trocar o vídeo invalida a escolha manual de formato (os formatos são de outro vídeo)
      if (s.tracks[t.rowId]?.videoId !== t.videoId) delete formatOverride[t.rowId]
      return {
        // o main devolve a posição na playlist de origem; na lista vale a posição global
        tracks: { ...s.tracks, [t.rowId]: { ...t, index: s.tracks[t.rowId]?.index ?? t.index } },
        selected: { ...s.selected, [t.rowId]: defaultSelected(t, s) },
        formatOverride
      }
    }),

  setFormatOverrides: (rowIds, choice) =>
    set((s) => {
      const formatOverride = { ...s.formatOverride }
      for (const id of rowIds) {
        if (choice) formatOverride[id] = choice
        else delete formatOverride[id]
      }
      return { formatOverride }
    })
  }
})

export function bindPlaylistEvents(): () => void {
  return window.api.playlist.onEvent((e) => {
    usePlaylist.getState().applyEvent(e)
    if (e.type === 'listed') {
      void window.api.settings.get().then((s) => usePlaylist.getState().refreshFolder(s.outputDir))
    }
  })
}
