import { describe, expect, it } from 'vitest'
import type { CdSourceTrack } from './ipc'
import {
  AUDIO_MEDIA,
  DEFAULT_CD_OPTIONS,
  buildCue,
  cdTextSafe,
  discFolder,
  estimateMp3Bytes,
  planDiscs,
  planExport,
  safeName,
  trackFileName
} from './cdexport'

const track = (key: string, durationSec: number): CdSourceTrack => ({
  key, filePath: `C:\\m\\${key}.opus`, title: key, artist: null, durationSec, hasCover: true, sizeBytes: 0, origin: 'folder'
})

describe('safeName', () => {
  it('remove caracteres proibidos e as trocas fullwidth do yt-dlp', () => {
    expect(safeName('AC⧸DC： Back？ In "Black" <live>|*')).toBe('AC DC Back In Black live')
  })
  it('remove emoji e mantém letras de outros alfabetos', () => {
    expect(safeName('🔥 아이유 - 좋은 날 ✨')).toBe('아이유 - 좋은 날')
  })
  it('corta em 60 caracteres e não termina em ponto/espaço', () => {
    const s = safeName('a'.repeat(59) + ' bbbb')
    expect([...s].length).toBeLessThanOrEqual(60)
    expect(safeName('Nome terminando...')).toBe('Nome terminando')
  })
  it('usa "Faixa" se nada sobrar', () => {
    expect(safeName('🔥🔥')).toBe('Faixa')
  })
})

describe('cdTextSafe', () => {
  it('tira acentos, troca aspas e descarta o que não é ASCII', () => {
    expect(cdTextSafe('Coração "Ação" 아이유')).toBe("Coracao 'Acao'")
  })
})

describe('nomes de arquivo e pastas', () => {
  it('numera com 3 dígitos no MP3 e 2 no WAV', () => {
    expect(trackFileName(7, 'Song', 'mp3')).toBe('007 - Song.mp3')
    expect(trackFileName(7, 'Song', 'wav')).toBe('07 - Song.wav')
  })
  it('pasta do disco conforme a mídia', () => {
    expect(discFolder('mp3', 2, 'dvd')).toBe('DVD2')
    expect(discFolder('mp3', 2, 'cd700')).toBe('CD2')
    expect(discFolder('audio', 1, 'dvd')).toBe('CD1')
  })
})

describe('planDiscs', () => {
  const items = (secs: number[]) => secs.map((s, i) => ({ key: `t${i + 1}`, seconds: s, bytes: s }))

  it('divide por duração sem reordenar', () => {
    const d = planDiscs(items([40, 30, 20, 50]), { maxTracks: 99, maxSeconds: 90 })
    expect(d.map((x) => x.keys)).toEqual([['t1', 't2', 't3'], ['t4']])
  })
  it('respeita o limite de faixas', () => {
    const d = planDiscs(items([1, 1, 1, 1, 1]), { maxTracks: 2 })
    expect(d.map((x) => x.keys.length)).toEqual([2, 2, 1])
  })
  it('respeita bytes', () => {
    const d = planDiscs(items([60, 60, 60]), { maxTracks: 99, maxBytes: 130 })
    expect(d.length).toBe(2)
  })
  it('corte manual começa um disco novo', () => {
    const d = planDiscs(items([10, 10, 10, 10]), { maxTracks: 99, maxSeconds: 1000 }, new Set(['t3']))
    expect(d.map((x) => x.keys)).toEqual([['t1', 't2'], ['t3', 't4']])
  })
  it('corte na primeira faixa não cria disco vazio', () => {
    const d = planDiscs(items([10, 10]), { maxTracks: 99 }, new Set(['t1']))
    expect(d.length).toBe(1)
  })
  it('marca faixa maior que o disco', () => {
    const d = planDiscs(items([10, 200, 10]), { maxTracks: 99, maxSeconds: 100 })
    expect(d.map((x) => x.overflow)).toEqual([false, true, false])
  })
})

describe('planExport', () => {
  it('CD de áudio: 80 min por disco', () => {
    // 20 faixas de 5 min = 100 min → 2 discos
    const tracks = Array.from({ length: 20 }, (_, i) => track(`k${i}`, 300))
    const p = planExport(tracks, { ...DEFAULT_CD_OPTIONS, mp3: false, audio: true }, new Set())
    expect(p.mp3).toBeNull()
    expect(p.audio?.length).toBe(2)
    expect(p.audio?.[0].seconds).toBeLessThanOrEqual(AUDIO_MEDIA.cd80.maxSeconds)
  })
  it('CD de MP3 320k: ~5 h por CD de 700 MB', () => {
    // 100 faixas de 4 min = 400 min; ~9,4 MB cada → ~74 por disco
    const tracks = Array.from({ length: 100 }, (_, i) => track(`k${i}`, 240))
    const p = planExport(tracks, DEFAULT_CD_OPTIONS, new Set())
    expect(p.mp3?.length).toBe(2)
    expect(estimateMp3Bytes(240, false)).toBeCloseTo(9_604_000, -3)
  })
})

describe('buildCue', () => {
  it('gera FILE/TRACK/INDEX sem pausa e com CD-Text', () => {
    const cue = buildCue('Minha Playlist CD1', [
      { fileName: '01 - Música.wav', title: 'Música', artist: 'Artista' },
      { fileName: '02 - Outra.wav', title: 'Outra', artist: null }
    ], true)
    expect(cue).toContain('TITLE "Minha Playlist CD1"')
    expect(cue).toContain('FILE "01 - Música.wav" WAVE\r\n  TRACK 01 AUDIO\r\n    TITLE "Musica"\r\n    PERFORMER "Artista"\r\n    INDEX 01 00:00:00')
    expect(cue).toContain('TRACK 02 AUDIO')
    expect(cue).not.toContain('PREGAP')
  })
  it('sem CD-Text quando o aparelho não mostra nomes', () => {
    const cue = buildCue('X', [{ fileName: '01 - a.wav', title: 'a', artist: 'b' }], false)
    expect(cue).not.toContain('TITLE')
    expect(cue).not.toContain('PERFORMER')
  })
})
