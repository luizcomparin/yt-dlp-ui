import { COVER_MAX_PX, LOUDNORM, MP3_BITRATE_KBPS } from '@shared/cdexport'

// Argumentos de ffmpeg/ffprobe da exportação para CD (puros, testados em args.test.ts).

/** Medição da 1ª passagem do loudnorm. */
export interface LoudnessMeasure {
  input_i: string
  input_tp: string
  input_lra: string
  input_thresh: string
  target_offset: string
}

/** Dados do ffprobe que a exportação usa. */
export interface ProbeInfo {
  durationSec: number | null
  title: string | null
  artist: string | null
  hasCover: boolean
}

const loudnormBase = `loudnorm=I=${LOUDNORM.I}:TP=${LOUDNORM.TP}:LRA=${LOUDNORM.LRA}`

export function probeArgs(file: string): string[] {
  return [
    '-v', 'error', '-print_format', 'json',
    '-show_entries', 'format=duration:format_tags=title,artist:stream=codec_type,disposition:stream_tags=title,artist',
    '-i', file
  ]
}

/** Lê a saída JSON do ffprobe. Tags podem estar no formato (mp3/m4a) ou no stream de áudio (opus/ogg). */
export function parseProbe(json: string): ProbeInfo | null {
  let data: {
    format?: { duration?: string; tags?: Record<string, string> }
    streams?: Array<{ codec_type?: string; tags?: Record<string, string> }>
  }
  try {
    data = JSON.parse(json)
  } catch {
    return null
  }
  const streams = data.streams ?? []
  const audio = streams.find((s) => s.codec_type === 'audio')
  if (!audio) return null
  const tag = (name: string): string | null => {
    for (const tags of [data.format?.tags, audio.tags]) {
      if (!tags) continue
      for (const [k, v] of Object.entries(tags)) if (k.toLowerCase() === name && v.trim()) return v.trim()
    }
    return null
  }
  const duration = Number(data.format?.duration)
  return {
    durationSec: Number.isFinite(duration) && duration > 0 ? duration : null,
    title: tag('title'),
    artist: tag('artist'),
    hasCover: streams.some((s) => s.codec_type === 'video')
  }
}

/** 1ª passagem do volume uniforme: só mede (saída descartada). */
export function measureArgs(input: string): string[] {
  return ['-hide_banner', '-nostdin', '-i', input, '-map', '0:a:0', '-af', `${loudnormBase}:print_format=json`, '-f', 'null', '-']
}

/** Extrai o bloco JSON que o loudnorm imprime no fim do stderr. */
export function parseLoudnorm(stderr: string): LoudnessMeasure | null {
  const start = stderr.lastIndexOf('{')
  const end = stderr.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try {
    const m = JSON.parse(stderr.slice(start, end + 1)) as Partial<LoudnessMeasure>
    const keys = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'] as const
    if (keys.some((k) => m[k] == null || !Number.isFinite(Number(m[k])))) return null // ex.: silêncio → "-inf"
    return m as LoudnessMeasure
  } catch {
    return null
  }
}

/** Filtro de áudio: (loudnorm com a medição, se houver) + reamostragem para 44,1 kHz. */
export function audioFilter(measure: LoudnessMeasure | null): string {
  const resample = 'aresample=44100'
  if (!measure) return resample
  return (
    `${loudnormBase}:measured_I=${measure.input_i}:measured_TP=${measure.input_tp}:measured_LRA=${measure.input_lra}` +
    `:measured_thresh=${measure.input_thresh}:offset=${measure.target_offset}:linear=true,${resample}`
  )
}

export interface Mp3Job {
  input: string
  output: string
  measure: LoudnessMeasure | null
  /** Embute a capa (reduzida). Só passe true se o arquivo tiver capa. */
  cover: boolean
  /** null = sem tags de nome (aparelho que não mostra nomes): só o número da faixa. */
  tags: { title: string; artist: string | null; album: string } | null
  track: { n: number; total: number }
}

const common = ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-progress', 'pipe:1', '-nostats']

/** MP3 CBR 320k 44,1 kHz estéreo, ID3v2.3 + ID3v1 (aparelhos antigos não leem ID3v2.4). */
export function mp3Args(j: Mp3Job): string[] {
  const args = [...common, '-i', j.input, '-map', '0:a:0']
  if (j.cover) args.push('-map', '0:v:0')
  args.push('-map_metadata', '-1', '-af', audioFilter(j.measure))
  args.push('-c:a', 'libmp3lame', '-b:a', `${MP3_BITRATE_KBPS}k`, '-ar', '44100', '-ac', '2')
  if (j.cover) {
    args.push(
      '-filter:v', `scale=${COVER_MAX_PX}:${COVER_MAX_PX}:force_original_aspect_ratio=decrease`,
      '-c:v', 'mjpeg', '-q:v', '3', '-disposition:v:0', 'attached_pic',
      '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)'
    )
  }
  if (j.tags) {
    args.push('-metadata', `title=${j.tags.title}`, '-metadata', `album=${j.tags.album}`)
    if (j.tags.artist) args.push('-metadata', `artist=${j.tags.artist}`)
  }
  args.push('-metadata', `track=${j.track.n}/${j.track.total}`)
  args.push('-id3v2_version', '3', '-write_id3v1', '1', '-f', 'mp3', j.output)
  return args
}

/** WAV PCM 16 bits / 44,1 kHz / estéreo (CD de áudio). */
export function wavArgs(input: string, output: string, measure: LoudnessMeasure | null): string[] {
  return [
    ...common, '-i', input, '-map', '0:a:0', '-map_metadata', '-1', '-af', audioFilter(measure),
    '-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2', '-f', 'wav', output
  ]
}

/** Linha do `-progress pipe:1` → segundos processados (ou null). */
export function parseProgressLine(line: string): number | null {
  const m = line.match(/^out_time_us=(\d+)/)
  return m ? Number(m[1]) / 1e6 : null
}
