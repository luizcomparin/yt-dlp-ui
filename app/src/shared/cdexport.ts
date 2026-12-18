// Regras puras da exportação para CD (F7): nomes seguros, divisão em discos, CUE com CD-Text.
// Usadas pela UI (planejador) e pelo main (execução). Ver docs/modulos/cdexport.md.

import type { CdAudioMedia, CdExportOptions, CdMp3Media, CdSourceTrack } from './ipc'

/** Taxa fixa do MP3: a melhor possível (CBR, compatível com aparelhos antigos). */
export const MP3_BITRATE_KBPS = 320

/** Volume uniforme: alvo do loudnorm (EBU R128). */
export const LOUDNORM = { I: -14, TP: -1.5, LRA: 11 } as const

/** Capa embutida no MP3 (opção "pequena"). */
export const COVER_MAX_PX = 500

/** Setores de 2048 bytes: CD-R 80 min = 360.000, 74 min = 333.000. DVD-R ≈ 4,7 GB. */
const CD80_BYTES = 360_000 * 2048
const CD74_BYTES = 333_000 * 2048
const DVD_BYTES = 4_700_000_000
/** Margem para o sistema de arquivos (ISO 9660/Joliet) e arredondamentos. */
const FS_MARGIN = 0.97

export const MP3_MEDIA: Record<CdMp3Media, { label: string; prefix: string; maxBytes: number }> = {
  cd700: { label: 'CD-R/RW 700 MB', prefix: 'CD', maxBytes: Math.floor(CD80_BYTES * FS_MARGIN) },
  cd650: { label: 'CD-R/RW 650 MB', prefix: 'CD', maxBytes: Math.floor(CD74_BYTES * FS_MARGIN) },
  dvd: { label: 'DVD-R/RW 4,7 GB', prefix: 'DVD', maxBytes: Math.floor(DVD_BYTES * FS_MARGIN) }
}

export const AUDIO_MEDIA: Record<CdAudioMedia, { label: string; maxSeconds: number }> = {
  // 30 s de folga para o lead-in/pregap da 1ª faixa e diferenças de gravador
  cd80: { label: 'CD-R/RW 80 min', maxSeconds: 80 * 60 - 30 },
  cd74: { label: 'CD-R/RW 74 min', maxSeconds: 74 * 60 - 30 }
}

/** Muitos aparelhos não leem mais de ~255 arquivos por pasta (cada disco é uma pasta). */
export const MP3_MAX_FILES_PER_DISC = 255
/** Limite do padrão Red Book. */
export const AUDIO_MAX_TRACKS = 99

export const DEFAULT_CD_OPTIONS: CdExportOptions = {
  mp3: true,
  audio: false,
  mp3Media: 'cd700',
  audioMedia: 'cd80',
  showNames: true,
  cover: 'small',
  normalize: false
}

// ---------- nomes ----------

const FULLWIDTH_OR_FORBIDDEN = /[⧸⧹：＊？＂＜＞｜\\/:*?"<>|]/g

/**
 * Nome de arquivo curto e seguro para CD (ISO 9660/Joliet) e displays:
 * sem caracteres proibidos no Windows (nem as trocas "fullwidth" do yt-dlp), sem emoji, até `max` caracteres.
 * Letras de qualquer alfabeto (coreano, japonês…) são mantidas: o Joliet aceita Unicode.
 */
export function safeName(title: string, max = 60): string {
  const cleaned = title
    .replace(FULLWIDTH_OR_FORBIDDEN, ' ')
    .replace(/\p{Extended_Pictographic}|[\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/\p{Cc}|\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = [...cleaned]
  let out = chars.length > max ? chars.slice(0, max).join('').trim() : cleaned
  out = out.replace(/[. ]+$/, '') // Windows não aceita nome terminando em ponto/espaço
  return out || 'Faixa'
}

/**
 * Texto para CD-Text: na prática os aparelhos só mostram ASCII/Latin-1.
 * Remove acentos, troca aspas duplas (quebram o .cue) e descarta o resto.
 */
export function cdTextSafe(text: string, max = 80): string {
  const ascii = text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/["“”]/g, "'")
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return ascii.slice(0, max).trim()
}

/** "001 - Título.mp3" / "01 - Título.wav". */
export function trackFileName(n: number, title: string, kind: 'mp3' | 'wav'): string {
  const num = String(n).padStart(kind === 'mp3' ? 3 : 2, '0')
  return `${num} - ${safeName(title)}.${kind}`
}

/** Pasta do disco: "CD1", "DVD2"… */
export function discFolder(kind: 'mp3' | 'audio', n: number, mp3Media: CdMp3Media): string {
  return `${kind === 'mp3' ? MP3_MEDIA[mp3Media].prefix : 'CD'}${n}`
}

// ---------- divisão em discos ----------

export interface DiscLimits {
  maxTracks: number
  maxSeconds?: number
  maxBytes?: number
}

export interface PlanItem {
  key: string
  seconds: number
  bytes: number
}

export interface PlannedDisc {
  keys: string[]
  seconds: number
  bytes: number
  /** Uma faixa sozinha já passa do limite do disco (não cabe em disco nenhum). */
  overflow: boolean
}

/**
 * Divide as faixas (na ordem dada) em discos, sem reordenar.
 * `cuts`: chaves que devem começar um disco novo (ajuste manual do planejador).
 */
export function planDiscs(items: PlanItem[], limits: DiscLimits, cuts: ReadonlySet<string> = new Set()): PlannedDisc[] {
  const discs: PlannedDisc[] = []
  let cur: PlannedDisc | null = null
  const fits = (d: PlannedDisc, it: PlanItem): boolean =>
    d.keys.length < limits.maxTracks &&
    (limits.maxSeconds == null || d.seconds + it.seconds <= limits.maxSeconds) &&
    (limits.maxBytes == null || d.bytes + it.bytes <= limits.maxBytes)
  for (const it of items) {
    if (!cur || (cuts.has(it.key) && cur.keys.length) || !fits(cur, it)) {
      cur = { keys: [], seconds: 0, bytes: 0, overflow: false }
      discs.push(cur)
    }
    cur.keys.push(it.key)
    cur.seconds += it.seconds
    cur.bytes += it.bytes
    if ((limits.maxSeconds != null && cur.seconds > limits.maxSeconds) || (limits.maxBytes != null && cur.bytes > limits.maxBytes)) {
      cur.overflow = true
    }
  }
  return discs
}

/** Tamanho estimado de um MP3 CBR (áudio + tags + capa). */
export function estimateMp3Bytes(seconds: number, cover: boolean): number {
  return Math.ceil((seconds * MP3_BITRATE_KBPS * 1000) / 8) + (cover ? 60_000 : 4_000)
}

/** WAV 44,1 kHz / 16 bits / estéreo. */
export function estimateWavBytes(seconds: number): number {
  return Math.ceil(seconds * 44_100 * 4) + 44
}

/** Planos dos dois tipos de CD para as faixas (na ordem) e opções dadas. */
export function planExport(
  tracks: CdSourceTrack[],
  opts: CdExportOptions,
  cuts: ReadonlySet<string>
): { mp3: PlannedDisc[] | null; audio: PlannedDisc[] | null } {
  const secs = (t: CdSourceTrack): number => t.durationSec ?? 0
  return {
    mp3: opts.mp3
      ? planDiscs(
          tracks.map((t) => ({ key: t.key, seconds: secs(t), bytes: estimateMp3Bytes(secs(t), opts.cover === 'small' && t.hasCover) })),
          { maxTracks: MP3_MAX_FILES_PER_DISC, maxBytes: MP3_MEDIA[opts.mp3Media].maxBytes },
          cuts
        )
      : null,
    audio: opts.audio
      ? planDiscs(
          tracks.map((t) => ({ key: t.key, seconds: secs(t), bytes: estimateWavBytes(secs(t)) })),
          { maxTracks: AUDIO_MAX_TRACKS, maxSeconds: AUDIO_MEDIA[opts.audioMedia].maxSeconds },
          cuts
        )
      : null
  }
}

// ---------- CUE ----------

export interface CueTrack {
  fileName: string
  title: string
  artist: string | null
}

/**
 * Folha .cue de um CD de áudio: um WAV por faixa, sem pausa entre faixas (só o pregap obrigatório
 * da 1ª, que o gravador põe sozinho). Com `cdText`, inclui TITLE/PERFORMER (CD-Text).
 */
export function buildCue(albumTitle: string, tracks: CueTrack[], cdText: boolean): string {
  const lines: string[] = ['REM COMMENT "yt-dlp UI"']
  if (cdText) {
    lines.push(`TITLE "${cdTextSafe(albumTitle) || 'Audio CD'}"`, 'PERFORMER "Various Artists"')
  }
  tracks.forEach((t, i) => {
    const n = String(i + 1).padStart(2, '0')
    lines.push(`FILE "${t.fileName.replace(/"/g, "'")}" WAVE`, `  TRACK ${n} AUDIO`)
    if (cdText) {
      lines.push(`    TITLE "${cdTextSafe(t.title) || `Faixa ${n}`}"`)
      const artist = t.artist ? cdTextSafe(t.artist) : ''
      if (artist) lines.push(`    PERFORMER "${artist}"`)
    }
    lines.push('    INDEX 01 00:00:00')
  })
  return lines.join('\r\n') + '\r\n'
}
