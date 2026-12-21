import { describe, expect, it } from 'vitest'
import type { PlaylistInfo, Track } from '@shared/ipc'
import { rebuildOrder, reindex, summarize, withoutRows, type Source } from './sources'

const pl = (id: string, title: string, count: number): PlaylistInfo => ({ id, url: `u-${id}`, title, channel: 'c', count, isSingleVideo: false })
const track = (id: string, index: number): Track => ({ rowId: id, videoId: id, index } as Track)

describe('summarize', () => {
  it('vazio, uma fonte e várias', () => {
    expect(summarize([])).toBeNull()
    expect(summarize([{ url: 'a', playlist: null }])).toBeNull()
    const a = pl('A', 'Rock', 10)
    expect(summarize([{ url: 'a', playlist: a }])).toBe(a)
    const sum = summarize([{ url: 'a', playlist: a }, { url: 'b', playlist: pl('B', 'Jazz', 5) }, { url: 'c', playlist: null }])
    expect(sum).toMatchObject({ id: 'A', title: 'Rock + 1 outra', count: 15, isSingleVideo: false, channel: null })
    expect(summarize([{ url: 'a', playlist: a }, { url: 'b', playlist: a }, { url: 'c', playlist: a }])?.title).toBe('Rock + 2 outras')
  })
})

describe('rebuildOrder', () => {
  const sources: Source[] = [{ url: 'a', playlist: null }, { url: 'b', playlist: null }, { url: 'c', playlist: null }]
  const rowSource = { a1: 'a', a2: 'a', b1: 'b', b2: 'b', c1: 'c' }
  const order = ['a1', 'a2', 'b1', 'b2', 'c1']

  it('a fonte recarregada fica no lugar dela, com a ordem nova', () => {
    expect(rebuildOrder(sources, order, rowSource, 'b', ['b3', 'b2'])).toEqual(['a1', 'a2', 'b3', 'b2', 'c1'])
  })

  it('fonte nova entra no fim', () => {
    const more = [...sources, { url: 'd', playlist: null }]
    expect(rebuildOrder(more, order, rowSource, 'd', ['d1'])).toEqual([...order, 'd1'])
  })
})

describe('reindex / withoutRows', () => {
  it('index vira a posição global, sem recriar faixas que já estão certas', () => {
    const t1 = track('x', 1)
    const tracks = { x: t1, y: track('y', 7) }
    reindex(tracks, ['x', 'y'])
    expect(tracks.x).toBe(t1)
    expect(tracks.y.index).toBe(2)
  })

  it('remove só as chaves pedidas', () => {
    expect(withoutRows({ a: 1, b: 2, c: 3 }, new Set(['b']))).toEqual({ a: 1, c: 3 })
  })
})
