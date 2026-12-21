import { describe, expect, it } from 'vitest'
import type { AudioFormat, Track } from './ipc'
import { applyCustomOrder, audioLanguageName, CUSTOM_SORT_ID, filterTracks, formatLabel, formatSelector, groupFormats, markOriginal, moveToPosition, needsReplacement, numberPrefix, orderTracks, pickFormat, sortTracks } from './tracks'

const fmt = (formatId: string, ext: string, acodec: string, abr: number, extra: Partial<AudioFormat> = {}): AudioFormat => ({
  formatId, ext, acodec, abr, asr: 48000, filesize: abr * 1000, filesizeIsEstimate: false, note: null, language: null, drc: false, original: true, ...extra
})
const F251 = fmt('251', 'webm', 'opus', 137)
const F140 = fmt('140', 'm4a', 'mp4a.40.2', 129)
const F251DRC = fmt('251-drc', 'webm', 'opus', 150, { drc: true })

const track = (index: number, over: Partial<Track> = {}): Track => ({
  rowId: `id${index}`, videoId: `id${index}`, url: '', index, title: `Faixa ${index}`, channel: 'canal', duration: 100 + index, thumbnail: '',
  uploadDate: null, availability: 'available', availabilityReason: null, sizeBytes: null, sizeIsEstimate: false,
  bestFormat: F251, formats: [F140, F251DRC, F251], videoFormats: [], enrichedAt: 1, replacedFrom: null, ...over
})

const ids = (ts: Track[]): number[] => ts.map((t) => t.index)

describe('sortTracks', () => {
  const ts = [
    track(1, { uploadDate: '20200101', title: 'Bravo', duration: 300 }),
    track(2, { uploadDate: '20220101', title: 'alfa', duration: 100 }),
    track(3, { uploadDate: null, title: 'Ágata', duration: null }), // ainda não enriquecida
    track(4, { uploadDate: '20210101', title: 'charlie', duration: 200 })
  ]

  it('ordem da playlist e inversa', () => {
    expect(ids(sortTracks(ts, { key: 'playlist', dir: 'asc' }))).toEqual([1, 2, 3, 4])
    expect(ids(sortTracks(ts, { key: 'playlist', dir: 'desc' }))).toEqual([4, 3, 2, 1])
  })

  it('mais recentes / mais antigas, com sem-data sempre no fim', () => {
    expect(ids(sortTracks(ts, { key: 'date', dir: 'desc' }))).toEqual([2, 4, 1, 3])
    expect(ids(sortTracks(ts, { key: 'date', dir: 'asc' }))).toEqual([1, 4, 2, 3])
  })

  it('título ignora caixa e acentos', () => {
    expect(ids(sortTracks(ts, { key: 'title', dir: 'asc' }))).toEqual([3, 2, 1, 4])
  })

  it('duração com nulos no fim', () => {
    expect(ids(sortTracks(ts, { key: 'duration', dir: 'asc' }))).toEqual([2, 4, 1, 3])
  })

  it('não muta a entrada', () => {
    const copy = [...ts]
    sortTracks(ts, { key: 'title', dir: 'desc' })
    expect(copy).toEqual(ts)
  })
})

describe('filterTracks', () => {
  const ts = [
    track(1, { title: 'Canção Bonita' }),
    track(2, { availability: 'private' }),
    track(3, { availability: 'restricted', channel: 'NightcoreLounge' })
  ]
  it('oculta indisponíveis (restrito continua)', () => {
    expect(ids(filterTracks(ts, { text: '', availability: 'available' }))).toEqual([1, 3])
  })
  it('busca por título ou canal sem acento', () => {
    expect(ids(filterTracks(ts, { text: 'cancao', availability: 'all' }))).toEqual([1])
    expect(ids(filterTracks(ts, { text: 'nightcore', availability: 'all' }))).toEqual([3])
  })

  it('precisam substituir: indisponíveis e restritas sem formatos, exceto as já substituídas', () => {
    const rep = { videoId: 'x', title: 'orig', availability: 'deleted' as const, availabilityReason: null }
    const list = [
      track(1),
      track(2, { availability: 'private' }),
      track(3, { availability: 'deleted' }),
      track(4, { availability: 'restricted', formats: [] }),
      track(5, { availability: 'restricted' }), // restrita mas com formatos (ex.: cookies): baixável
      track(6, { replacedFrom: rep }) // já substituída
    ]
    expect(ids(filterTracks(list, { text: '', availability: 'needs-replacement' }))).toEqual([2, 3, 4])
    expect(ids(filterTracks(list, { text: '', availability: 'replaced' }))).toEqual([6])
    expect(needsReplacement(track(7, { availability: 'unavailable', replacedFrom: rep }))).toBe(false)
  })

  it('erros de download: usa o conjunto de vídeos com erro na fila (pelo vídeo efetivo)', () => {
    const list = [track(1), track(2), track(3, { videoId: 'substituto' })]
    const errs = new Set(['id2', 'substituto'])
    expect(ids(filterTracks(list, { text: '', availability: 'errors', errorVideoIds: errs }))).toEqual([2, 3])
    expect(ids(filterTracks(list, { text: '', availability: 'errors' }))).toEqual([])
  })
})

describe('pickFormat / formatSelector', () => {
  it('best usa o bestaudio do enriquecimento', () => {
    expect(pickFormat(track(1), 'best')?.formatId).toBe('251')
  })
  it('opus ignora DRC; m4a escolhe o AAC', () => {
    expect(pickFormat(track(1), 'opus')?.formatId).toBe('251')
    expect(pickFormat(track(1), 'm4a')?.formatId).toBe('140')
  })
  it('escolha manual tem prioridade', () => {
    expect(pickFormat(track(1), 'best', '140')?.formatId).toBe('140')
  })
  it('sem formatos cai para o bestFormat', () => {
    expect(pickFormat(track(1, { formats: [] }), 'm4a')?.formatId).toBe('251')
  })
  it('seletores sempre com fallback', () => {
    expect(formatSelector('best')).toBe('bestaudio')
    expect(formatSelector('m4a')).toBe('bestaudio[ext=m4a]/bestaudio')
  })
  it('rótulo', () => {
    expect(formatLabel(F140)).toBe('aac 129k')
    expect(formatLabel(F251DRC)).toBe('opus 150k (drc)')
  })
})

describe('dublagem automática (várias faixas de áudio)', () => {
  // recorte real (RsQTY9VLGPs): 20 dublagens + original em inglês; dublagens com bitrate maior
  const dub = (id: string, ext: string, acodec: string, abr: number, lang: string, note: string): AudioFormat =>
    fmt(id, ext, acodec, abr, { language: lang, note, original: false })
  const ORIG251 = fmt('251-20', 'webm', 'opus', 137, { language: 'en-US', note: 'English (US) original (default), medium' })
  const ORIG140 = fmt('140-20', 'm4a', 'mp4a.40.2', 129, { language: 'en-US', note: 'English (US) original (default), medium' })
  const formats = [
    dub('139-14', 'm4a', 'mp4a.40.5', 49, 'pt-BR', 'Portuguese (BR), low'),
    dub('251-19', 'webm', 'opus', 152, 'ta', 'Tamil, medium'),
    dub('140-0', 'm4a', 'mp4a.40.2', 130, 'ar', 'Arabic, medium'),
    dub('251-0', 'webm', 'opus', 122, 'pt-BR', 'Portuguese (BR), medium'),
    ORIG140,
    ORIG251
  ]
  const t = track(1, { bestFormat: ORIG251, formats })

  it('pickFormat ignora dublagens mesmo com bitrate maior', () => {
    expect(pickFormat(t, 'opus')?.formatId).toBe('251-20')
    expect(pickFormat(t, 'm4a')?.formatId).toBe('140-20')
  })
  it('escolha manual de uma dublagem é respeitada', () => {
    expect(pickFormat(t, 'opus', '251-0')?.formatId).toBe('251-0')
  })
  it('groupFormats: originais primeiro, dublagens por idioma em ordem alfabética', () => {
    const g = groupFormats(formats)
    expect(g.original.map((f) => f.formatId)).toEqual(['140-20', '251-20'])
    expect(g.dubbed.map((d) => d.language)).toEqual(['Arabic', 'Portuguese (BR)', 'Tamil'])
    expect(g.dubbed[1].formats.map((f) => f.formatId)).toEqual(['139-14', '251-0'])
  })
  it('vídeo comum: nenhum grupo de dublagem', () => {
    expect(groupFormats([F140, F251]).dubbed).toEqual([])
  })
  it('nome do idioma vem do note; sem note, do código', () => {
    expect(audioLanguageName(formats[0])).toBe('Portuguese (BR)')
    expect(audioLanguageName(fmt('x', 'webm', 'opus', 1, { language: 'ja' }))).toBe('ja')
  })
  it('markOriginal: usa a marca "original" do note quando existe', () => {
    const raw = [
      { note: 'Arabic, low', language: 'ar' },
      { note: 'English (US) original (default), low', language: 'en-US' },
      { note: 'English (US) descriptive, low', language: 'en-US' }
    ]
    expect(markOriginal(raw, 'en-US').map((f) => f.original)).toEqual([false, true, false])
  })
  it('markOriginal: sem marca, compara com o idioma do bestaudio; sem idioma, tudo é original', () => {
    const raw = [{ note: 'medium', language: 'en' }, { note: 'medium', language: 'fr' }, { note: 'low', language: null }]
    expect(markOriginal(raw, 'en').map((f) => f.original)).toEqual([true, false, true])
    expect(markOriginal(raw, null).map((f) => f.original)).toEqual([true, true, true])
  })
})

describe('ordem personalizada', () => {
  const list = Array.from({ length: 60 }, (_, i) => `id${i + 1}`)

  it('mover da 60 para a 2 desloca as seguintes uma posição para baixo', () => {
    const out = moveToPosition(list, 'id60', 2)
    expect(out.slice(0, 4)).toEqual(['id1', 'id60', 'id2', 'id3'])
    expect(out).toHaveLength(60)
    expect(out.indexOf('id59')).toBe(59)
  })
  it('mover para baixo e posições fora da faixa', () => {
    expect(moveToPosition(['a', 'b', 'c', 'd'], 'a', 3)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveToPosition(['a', 'b', 'c'], 'a', 99)).toEqual(['b', 'c', 'a'])
    expect(moveToPosition(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
    expect(moveToPosition(['a', 'b'], 'x', 1)).toEqual(['a', 'b'])
  })
  it('faixas fora da ordem manual vão para o fim, na ordem da playlist', () => {
    const ts = [track(1), track(2), track(3), track(4)]
    expect(ids(applyCustomOrder(ts, ['id3', 'gone', 'id1']))).toEqual([3, 1, 2, 4])
  })
  it('orderTracks: personalizada sem ordem salva cai na ordem da playlist', () => {
    const ts = [track(2), track(1)]
    expect(ids(orderTracks(ts, CUSTOM_SORT_ID, null))).toEqual([1, 2])
    expect(ids(orderTracks(ts, CUSTOM_SORT_ID, ['id2', 'id1']))).toEqual([2, 1])
    expect(ids(orderTracks(ts, 'playlist-rev', ['id1', 'id2']))).toEqual([2, 1])
  })
})

describe('numberPrefix', () => {
  it('largura mínima 2 e cresce com o total', () => {
    expect(numberPrefix(3, 9)).toBe('03')
    expect(numberPrefix(7, 612)).toBe('007')
  })
})
