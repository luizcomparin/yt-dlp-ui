import { describe, expect, it } from 'vitest'
import { audioFilter, mp3Args, parseLoudnorm, parseProbe, parseProgressLine, wavArgs } from './args'

describe('parseProbe', () => {
  it('lê duração, tags do stream (opus) e capa', () => {
    const json = JSON.stringify({
      format: { duration: '191.56' },
      streams: [
        { codec_type: 'audio', tags: { TITLE: 'Sing Me', artist: 'Alan Walker' } },
        { codec_type: 'video' }
      ]
    })
    expect(parseProbe(json)).toEqual({ durationSec: 191.56, title: 'Sing Me', artist: 'Alan Walker', hasCover: true })
  })
  it('prefere tags do formato (mp3/m4a) e aceita arquivo sem capa', () => {
    const json = JSON.stringify({ format: { duration: '10', tags: { title: 'A' } }, streams: [{ codec_type: 'audio', tags: { title: 'B' } }] })
    expect(parseProbe(json)).toMatchObject({ title: 'A', artist: null, hasCover: false })
  })
  it('null sem stream de áudio ou JSON inválido', () => {
    expect(parseProbe(JSON.stringify({ streams: [{ codec_type: 'video' }] }))).toBeNull()
    expect(parseProbe('x')).toBeNull()
  })
})

describe('loudnorm', () => {
  const stderr = `[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-7.40",\n\t"input_tp" : "2.79",\n\t"input_lra" : "9.90",\n\t"input_thresh" : "-17.88",\n\t"output_i" : "-12.01",\n\t"target_offset" : "-1.99"\n}\n[out#0/null] video:0KiB`
  it('extrai a medição do stderr', () => {
    expect(parseLoudnorm(stderr)).toMatchObject({ input_i: '-7.40', input_tp: '2.79', target_offset: '-1.99' })
  })
  it('descarta medição de silêncio (-inf)', () => {
    expect(parseLoudnorm(stderr.replace('"-7.40"', '"-inf"'))).toBeNull()
  })
  it('filtro: 2ª passagem linear + reamostragem', () => {
    const m = parseLoudnorm(stderr)
    expect(audioFilter(m)).toBe(
      'loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-7.40:measured_TP=2.79:measured_LRA=9.90:measured_thresh=-17.88:offset=-1.99:linear=true,aresample=44100'
    )
    expect(audioFilter(null)).toBe('aresample=44100')
  })
})

describe('mp3Args', () => {
  const base = { input: 'in.opus', output: 'out.mp3.part', measure: null, track: { n: 3, total: 12 } }
  it('CBR 320k, ID3v2.3 + v1, capa reduzida e tags', () => {
    const a = mp3Args({ ...base, cover: true, tags: { title: 'T', artist: 'A', album: 'P CD1' } })
    const s = a.join(' ')
    expect(s).toContain('-c:a libmp3lame -b:a 320k -ar 44100 -ac 2')
    expect(s).toContain('-map 0:v:0')
    expect(s).toContain('scale=500:500:force_original_aspect_ratio=decrease')
    expect(s).toContain('-id3v2_version 3 -write_id3v1 1')
    expect(a).toContain('title=T')
    expect(a).toContain('artist=A')
    expect(a).toContain('album=P CD1')
    expect(a).toContain('track=3/12')
    expect(a.slice(-3)).toEqual(['-f', 'mp3', 'out.mp3.part'])
  })
  it('sem capa e sem nomes: só o número da faixa', () => {
    const a = mp3Args({ ...base, cover: false, tags: null })
    expect(a).not.toContain('0:v:0')
    expect(a.some((x) => x.startsWith('title='))).toBe(false)
    expect(a).toContain('track=3/12')
  })
})

describe('wavArgs / progresso', () => {
  it('PCM 16 bits 44,1 kHz estéreo sem metadados', () => {
    expect(wavArgs('in', 'out', null).join(' ')).toContain('-map_metadata -1 -af aresample=44100 -c:a pcm_s16le -ar 44100 -ac 2 -f wav out')
  })
  it('lê out_time_us', () => {
    expect(parseProgressLine('out_time_us=1500000')).toBe(1.5)
    expect(parseProgressLine('progress=continue')).toBeNull()
  })
})
