import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlaylistEvent } from '@shared/ipc'

// Fila de links do store, com o processo principal simulado (sem rede) e relógio falso.

type Store = (typeof import('./playlist'))['usePlaylist']
type Event = PlaylistEvent extends infer E ? (E extends PlaylistEvent ? Omit<E, 'loadId'> : never) : never

const yt = (n: number): string => `https://www.youtube.com/watch?v=video${String(n).padStart(6, '0')}`
const IG = 'https://www.instagram.com/p/abcdefghijk/'

let store: Store
/** Links pedidos ao processo principal, em ordem. */
let requested: string[]
let enriched: Set<string>
let blockYoutube: boolean
let broken: Set<string>
let cancelMs: number

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  requested = []
  enriched = new Set()
  blockYoutube = false
  broken = new Set()
  cancelMs = 300
  let seq = 0
  let current = { cancelled: false }
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

  const load = async (url: string): Promise<{ loadId: string }> => {
    requested.push(url)
    current.cancelled = true
    const me = (current = { cancelled: false })
    const loadId = `L${++seq}`
    const send = (e: Event): void => {
      if (!me.cancelled) store.getState().applyEvent({ loadId, ...e } as PlaylistEvent)
    }
    void (async () => {
      await sleep(600)
      if (blockYoutube && url.includes('youtube')) return send({ type: 'error', message: 'bloqueado', rateLimited: true })
      if (broken.has(url)) return send({ type: 'error', message: `falhou ${url}` })
      send({ type: 'info', playlist: { id: url, url, title: url, channel: null, count: 1, isSingleVideo: true } })
      send({ type: 'tracks', tracks: [{ rowId: url, videoId: url, title: url, availability: 'available', index: 1 } as never] })
      send({ type: 'listed', videoIds: [url] })
      if (!enriched.has(url)) await sleep(3000)
      if (!me.cancelled) enriched.add(url)
      send({ type: 'enriched' })
    })()
    return { loadId }
  }

  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.stubGlobal('window', {
    api: {
      settings: { get: async () => ({ outputDir: 'x' }) },
      playlist: {
        load,
        cancel: async () => {
          current.cancelled = true
          await sleep(cancelMs)
        }
      }
    }
  })
  store = (await import('./playlist')).usePlaylist
  store.setState({ refreshFolder: async () => {} })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Copia os links com `gap` ms entre eles e espera tudo terminar. */
async function copyAll(urls: string[], gap: number): Promise<void> {
  for (const u of urls) {
    void store.getState().load(u, false, true)
    await vi.advanceTimersByTimeAsync(gap)
  }
  await vi.advanceTimersByTimeAsync(urls.length * 10_000)
}

describe('vários links seguidos', () => {
  it.each([
    [3, 1000, 300],
    [20, 1000, 300],
    [10, 250, 600],
    [10, 0, 300],
    [10, 1000, 1500], // parar o anterior demora mais que o intervalo
    [10, 3700, 1500]
  ])('%i links a cada %i ms (parar leva %i ms): todos entram, na ordem, com detalhes', async (n, gap, cancel) => {
    cancelMs = cancel
    const urls = Array.from({ length: n }, (_, i) => yt(i))
    await copyAll(urls, gap)
    const s = store.getState()
    expect(s.sources.map((x) => x.url)).toEqual(urls)
    expect(s.order).toHaveLength(n)
    expect(enriched.size).toBe(n)
    expect(s).toMatchObject({ status: 'ready', pending: [], failed: [], loadingUrl: null })
  })

  it('o mesmo link repetido entra uma vez', async () => {
    await copyAll([yt(1), yt(2), yt(2), yt(1)], 100)
    expect(store.getState().order).toEqual([yt(1), yt(2)])
  })

  it('"Parar" no meio de uma interrupção não recomeça nada', async () => {
    void store.getState().load(yt(1))
    await vi.advanceTimersByTimeAsync(1000) // buscando detalhes
    void store.getState().load(yt(2))
    await vi.advanceTimersByTimeAsync(100)
    void store.getState().cancel()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(requested).toEqual([yt(1)])
    expect(store.getState()).toMatchObject({ status: 'ready', loadingUrl: null, pending: [] })
  })
})

describe('falhas', () => {
  it('guarda todos os links que falharam e "tentar de novo" os carrega', async () => {
    broken = new Set([yt(1), yt(3)])
    await copyAll([yt(1), yt(2), yt(3)], 1000)
    expect(store.getState().failed.map((f) => f.url)).toEqual([yt(1), yt(3)])
    expect(store.getState().order).toEqual([yt(2)])

    broken.clear()
    store.getState().retryFailed()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(store.getState().failed).toEqual([])
    expect(store.getState().order).toHaveLength(3)
  })

  it('bloqueio: consulta o site uma vez só, segura os outros links dele e segue com outros sites', async () => {
    blockYoutube = true
    await copyAll([yt(1), yt(2), IG, yt(3)], 1000)
    expect(requested).toEqual([yt(1), IG])
    expect(store.getState().pending.map((p) => p.url)).toEqual([yt(1), yt(2), yt(3)])
    expect(store.getState().order).toEqual([IG])

    // ainda bloqueado: uma tentativa só, e ninguém se perde
    store.getState().retryFailed()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(requested).toHaveLength(3)
    expect(store.getState().pending).toHaveLength(3)

    blockYoutube = false
    store.getState().retryFailed()
    await vi.advanceTimersByTimeAsync(40_000)
    expect(store.getState().pending).toEqual([])
    expect(store.getState().order).toHaveLength(4)
  })

  it('Carregar à mão tenta mesmo com o site bloqueado; link copiado, não', async () => {
    blockYoutube = true
    await copyAll([yt(1), yt(2)], 1000)
    expect(requested).toEqual([yt(1)])
    void store.getState().load(yt(3))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(requested).toHaveLength(2)
    expect(store.getState().pending).toHaveLength(3)
  })

  it('dispensar descarta as falhas e os segurados', async () => {
    blockYoutube = true
    broken.add(IG)
    await copyAll([yt(1), IG], 1000)
    store.getState().dismissFailed()
    expect(store.getState()).toMatchObject({ failed: [], pending: [] })
  })
})
