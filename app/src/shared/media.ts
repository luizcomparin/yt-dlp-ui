// O que cada faixa vai baixar: áudio ou vídeo, qual formato, rótulo e tamanho (R1 + vídeo, ADR 0008).
// Regras puras, compartilhadas entre UI (prévia na tabela) e main (comando do yt-dlp). Testadas em media.test.ts.
import type { AudioFormat, AudioPreference, DownloadedFormat, EnqueueDownload, MediaKind, Track, VideoContainer, VideoFormat, VideoQuality } from './ipc'
import { isPostVideo } from './sites'
import { formatLabel, formatSelector, pickFormat } from './tracks'

/** Configurações que definem o padrão de cada faixa. */
export interface MediaDefaults {
  mediaType: MediaKind
  audioFormat: AudioPreference
  videoQuality: VideoQuality
  videoContainer: VideoContainer
}

export const VIDEO_QUALITIES: Array<{ value: VideoQuality; label: string }> = [
  { value: 'best', label: 'Melhor' },
  { value: '2160', label: '2160p (4K)' },
  { value: '1440', label: '1440p' },
  { value: '1080', label: '1080p' },
  { value: '720', label: '720p' },
  { value: '480', label: '480p' },
  { value: '360', label: '360p' }
]

export const AUDIO_PREF_LABEL: Record<AudioPreference, string> = { best: 'melhor áudio', opus: 'opus', m4a: 'AAC (m4a)' }

// ---------- escolha por faixa ----------
// A escolha de uma faixa (store `formatOverride`) é uma string:
//   "<format_id>"            formato exato (escolhido no select da linha; áudio ou vídeo)
//   "rule:audio:<pref>"      regra aplicada à seleção: áudio best/opus/m4a
//   "rule:video:<quality>"   regra aplicada à seleção: vídeo até a qualidade
// Regras valem para qualquer vídeo; o format_id só existe no vídeo de onde veio.

export type MediaRule = { kind: 'audio'; pref: AudioPreference } | { kind: 'video'; quality: VideoQuality }

const RULE_PREFIX = 'rule:'

export const ruleChoice = (r: MediaRule): string => `${RULE_PREFIX}${r.kind}:${r.kind === 'audio' ? r.pref : r.quality}`

const AUDIO_PREFS: AudioPreference[] = ['best', 'opus', 'm4a']
const QUALITIES = VIDEO_QUALITIES.map((q) => q.value)

/** Regra codificada na escolha, ou null (format_id exato ou valor inválido). */
export function parseRule(choice: string | undefined): MediaRule | null {
  if (!choice?.startsWith(RULE_PREFIX)) return null
  const [kind, value] = choice.slice(RULE_PREFIX.length).split(':')
  if (kind === 'audio' && AUDIO_PREFS.includes(value as AudioPreference)) return { kind, pref: value as AudioPreference }
  if (kind === 'video' && QUALITIES.includes(value as VideoQuality)) return { kind, quality: value as VideoQuality }
  return null
}

export const defaultRule = (d: MediaDefaults): MediaRule =>
  d.mediaType === 'video' ? { kind: 'video', quality: d.videoQuality } : { kind: 'audio', pref: d.audioFormat }

/** Tipo padrão de um vídeo: o das configurações, exceto nos sites de posts (Instagram, Facebook, X), que é sempre vídeo (ADR 0010). */
export const defaultMediaFor = (videoId: string, d: MediaDefaults): MediaKind =>
  isPostVideo(videoId) ? 'video' : d.mediaType

const defaultRuleOf = (t: Track | null, d: MediaDefaults): MediaRule =>
  defaultRule(t ? { ...d, mediaType: defaultMediaFor(t.videoId, d) } : d)

export function ruleLabel(r: MediaRule): string {
  if (r.kind === 'audio') return `Áudio: ${AUDIO_PREF_LABEL[r.pref]}`
  return r.quality === 'best' ? 'Vídeo: melhor qualidade' : `Vídeo até ${r.quality}p`
}

// ---------- vídeo ----------

/** Codecs na ordem de preferência para o mesmo tamanho de quadro. */
const CODEC_ORDER: Record<VideoContainer, string[]> = {
  // mp4 = compatibilidade: H.264 abre em qualquer player/TV; VP9 e AV1 só quando não há H.264 (ex.: acima de 1080p)
  mp4: ['avc1', 'vp9', 'vp09', 'av01'],
  // mkv = qualidade por tamanho (ordem do próprio yt-dlp)
  mkv: ['av01', 'vp9', 'vp09', 'avc1']
}

const codecRank = (v: VideoFormat, container: VideoContainer): number => {
  const i = CODEC_ORDER[container].findIndex((c) => v.vcodec.startsWith(c))
  return i < 0 ? 99 : i
}

const isHdr = (v: VideoFormat): boolean => !!v.dynamicRange && v.dynamicRange !== 'SDR'

/** Nome curto do codec de vídeo. */
export const videoCodecName = (v: VideoFormat): string =>
  v.vcodec.startsWith('avc1') ? 'h264' : v.vcodec.startsWith('av01') ? 'av1' : v.vcodec.startsWith('vp') ? 'vp9' : v.vcodec.split('.')[0]

/** "1080p60", "2160p HDR". */
export function videoQualityLabel(v: VideoFormat): string {
  const q = v.quality != null ? `${v.quality}p` : v.height != null ? `${v.height}p` : '?'
  const fps = v.fps != null && v.fps > 30 ? String(Math.round(v.fps)) : ''
  return `${q}${fps}${isHdr(v) ? ' HDR' : ''}`
}

/**
 * Melhor vídeo até a qualidade pedida: maior qualidade ≤ teto, depois maior fps, SDR antes de HDR
 * (HDR fica desbotado em telas comuns), codec pela preferência do contêiner e, por fim, maior bitrate.
 * Sem nenhum formato ≤ teto, fica com o menor disponível.
 */
export function pickVideo(formats: VideoFormat[], quality: VideoQuality, container: VideoContainer): VideoFormat | null {
  if (!formats.length) return null
  const cap = quality === 'best' ? Infinity : Number(quality)
  const q = (v: VideoFormat): number => v.quality ?? 0
  const within = formats.filter((v) => q(v) <= cap)
  const lowest = Math.min(...formats.map(q))
  const pool = within.length ? within : formats.filter((v) => q(v) === lowest)
  return [...pool].sort(
    (a, b) =>
      q(b) - q(a) ||
      (b.fps ?? 0) - (a.fps ?? 0) ||
      Number(isHdr(a)) - Number(isHdr(b)) ||
      codecRank(a, container) - codecRank(b, container) ||
      (b.tbr ?? 0) - (a.tbr ?? 0)
  )[0]
}

/** Áudio que acompanha o vídeo: o melhor original, AAC de preferência no mp4 (compatibilidade). */
const videoAudio = (t: Track, container: VideoContainer): AudioFormat | null =>
  pickFormat(t, container === 'mp4' ? 'm4a' : 'best')

/** Seletor `-f` do áudio que acompanha o vídeo (o yt-dlp prioriza o idioma original). */
const audioPart = (container: VideoContainer): string => (container === 'mp4' ? 'ba[ext=m4a]/ba' : 'ba')

/**
 * Seletor genérico de vídeo até a qualidade, para quando o app não conhece os formatos do vídeo.
 * A qualidade é o lado menor do quadro: a altura ou, em vídeo sabidamente vertical, a largura (sem saber
 * a orientação, usa a altura: um vertical pode cair numa qualidade menor que a nominal).
 */
export function genericVideoSelector(quality: VideoQuality, container: VideoContainer, portrait = false): string {
  const h = quality === 'best' ? '' : `[${portrait ? 'width' : 'height'}<=${quality}]`
  const audio = container === 'mp4' ? ['ba[ext=m4a]', 'ba'] : ['ba']
  const parts = [...audio.map((a) => `bv*${h}+${a}`), `b${h}`, ...audio.map((a) => `bv*+${a}`), 'b']
  return [...new Set(parts)].join('/')
}

/** Seletor de um vídeo exato + áudio, com o genérico como reserva (format_id pode sumir entre o enriquecimento e o download). */
const exactVideoSelector = (id: string, container: VideoContainer, fallback: string): string =>
  `${audioPart(container)
    .split('/')
    .map((a) => `${id}+${a}`)
    .join('/')}/${fallback}`

// ---------- plano de download ----------

export interface DownloadPlan {
  kind: MediaKind
  /** Expressão `-f` do yt-dlp. */
  format: string
  /** Contêiner do vídeo (`--merge-output-format`); null para áudio. */
  container: VideoContainer | null
  /** Formato que se espera baixar; null = não se sabe (seletor genérico, sem os formatos do vídeo). */
  formatId: string | null
  /** Rótulo curto do que será baixado ("opus 137k", "1080p · h264"). */
  label: string
  size: number | null
  sizeIsEstimate: boolean
  /** Qualidade pedida que este vídeo não tem (vai baixar `label`, abaixo dela). */
  missingQuality: VideoQuality | null
  /** Faltam os formatos de vídeo (cache antigo): o download usa o seletor genérico e a prévia é aproximada. */
  needsVideoInfo: boolean
}

const sumSize = (parts: Array<{ filesize: number | null; filesizeIsEstimate: boolean } | null>): Pick<DownloadPlan, 'size' | 'sizeIsEstimate'> => {
  let size = 0
  let estimate = false
  for (const p of parts) {
    if (p?.filesize == null) return { size: null, sizeIsEstimate: true }
    size += p.filesize
    if (p.filesizeIsEstimate) estimate = true
  }
  return { size, sizeIsEstimate: estimate }
}

function audioPlan(t: Track | null, pref: AudioPreference, exact?: AudioFormat): DownloadPlan {
  const f = exact ?? (t ? pickFormat(t, pref) : null)
  return {
    kind: 'audio',
    format: exact ? exact.formatId : formatSelector(pref),
    container: null,
    formatId: f?.formatId ?? null,
    label: f ? formatLabel(f) : 'auto',
    size: f?.filesize ?? t?.sizeBytes ?? null,
    sizeIsEstimate: f ? f.filesizeIsEstimate : (t?.sizeIsEstimate ?? true),
    missingQuality: null,
    needsVideoInfo: false
  }
}

function videoPlan(t: Track | null, quality: VideoQuality, container: VideoContainer, exact?: VideoFormat): DownloadPlan {
  const generic = genericVideoSelector(quality, container)
  const formats = t?.videoFormats
  if (!t || !formats || !formats.length) {
    return {
      kind: 'video', format: generic, container, formatId: null,
      label: quality === 'best' ? 'vídeo' : `até ${quality}p`,
      size: null, sizeIsEstimate: true, missingQuality: null,
      // [] = vídeo enriquecido sem formatos de vídeo (ex.: restrito); null = cache antigo
      needsVideoInfo: !!t && formats == null && t.enrichedAt != null
    }
  }
  const v = exact ?? pickVideo(formats, quality, container)
  if (!v) return videoPlan(null, quality, container)
  const portrait = v.width != null && v.height != null && v.width < v.height
  // sem áudio conhecido, o vídeo pode ser mudo: aceita só o vídeo antes de cair no genérico
  const fallback = `${t.formats.length ? '' : `${v.formatId}/`}${genericVideoSelector(quality, container, portrait)}`
  const missing = !exact && quality !== 'best' && (v.quality ?? 0) < Number(quality)
  return {
    kind: 'video',
    format: exactVideoSelector(v.formatId, container, fallback),
    container,
    formatId: v.formatId,
    label: `${videoQualityLabel(v)} · ${videoCodecName(v)}`,
    ...sumSize([v, videoAudio(t, container)]),
    missingQuality: missing ? quality : null,
    needsVideoInfo: false
  }
}

/**
 * Plano de download de uma faixa. Prioridade: formato exato escolhido na linha > regra aplicada
 * à seleção > padrão das configurações. `t = null` → só pela regra (sem prévia de formato).
 */
export function planDownload(t: Track | null, d: MediaDefaults, choice?: string): DownloadPlan {
  if (choice && !choice.startsWith(RULE_PREFIX) && t) {
    const a = t.formats.find((f) => f.formatId === choice)
    if (a) return audioPlan(t, d.audioFormat, a)
    const v = t.videoFormats?.find((f) => f.formatId === choice)
    if (v) return videoPlan(t, d.videoQuality, d.videoContainer, v)
  }
  const rule = parseRule(choice) ?? defaultRuleOf(t, d)
  return rule.kind === 'audio' ? audioPlan(t, rule.pref) : videoPlan(t, rule.quality, d.videoContainer)
}

/** O plano como a fila recebe. */
export const toEnqueue = (p: DownloadPlan): EnqueueDownload => ({
  media: p.kind, format: p.format, container: p.container, formatId: p.formatId, label: p.label
})

// ---------- já baixado: neste formato ou em outro ----------

const sameFormat = (a: DownloadedFormat, b: DownloadedFormat): boolean =>
  a.media === b.media &&
  (!a.container || !b.container || a.container === b.container) &&
  // no vídeo o rótulo (qualidade + codec) também vale: o format_id pode mudar entre uma consulta e outra.
  // No áudio não: dublagens têm o mesmo rótulo do original
  (a.formatId === b.formatId || (a.media === 'video' && !!a.label && a.label === b.label))

/**
 * O que já foi baixado (`have`) atende ao formato pedido? Na dúvida (formato desconhecido de um dos lados)
 * responde que sim, para não baixar de novo à toa.
 */
export const hasFormat = (want: DownloadedFormat, have: DownloadedFormat[] | undefined): boolean =>
  !have?.length || want.formatId == null || have.some((h) => h.formatId == null || sameFormat(want, h))

/** Rótulo de um format_id da faixa ("720p · h264"), ou null se ela não o tem. */
export function labelOfFormat(t: Track, formatId: string): string | null {
  const v = t.videoFormats?.find((x) => x.formatId === formatId)
  if (v) return `${videoQualityLabel(v)} · ${videoCodecName(v)}`
  const a = t.formats.find((x) => x.formatId === formatId)
  return a ? formatLabel(a) : null
}

/** Só o tipo (áudio/vídeo) que a faixa vai baixar — barato, para marcas "baixada" e filtros. */
export function choiceKind(t: Track | null, d: MediaDefaults, choice?: string): MediaKind {
  if (choice && !choice.startsWith(RULE_PREFIX)) {
    if (t?.videoFormats?.some((f) => f.formatId === choice)) return 'video'
    if (t?.formats.some((f) => f.formatId === choice)) return 'audio'
  }
  return (parseRule(choice) ?? defaultRuleOf(t, d)).kind
}

/** Formatos de vídeo para o select da linha: maior qualidade primeiro, depois fps e codec. */
export function sortVideoFormats(formats: VideoFormat[], container: VideoContainer): VideoFormat[] {
  return [...formats].sort(
    (a, b) =>
      (b.quality ?? 0) - (a.quality ?? 0) ||
      (b.fps ?? 0) - (a.fps ?? 0) ||
      Number(isHdr(a)) - Number(isHdr(b)) ||
      codecRank(a, container) - codecRank(b, container)
  )
}

/** Chave das marcas "baixada"/"já na pasta": o áudio usa o videoId puro (compatível com o que já existe). */
export const mediaKey = (kind: MediaKind, id: string): string => (kind === 'audio' ? id : `video:${id}`)
