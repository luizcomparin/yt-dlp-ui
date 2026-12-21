// Detecção de duplicadas por nome de arquivo (R14).
// O yt-dlp no Windows troca caracteres proibidos por equivalentes "fullwidth" (/ → ⧸, : → ：, ? → ？…).
// Para comparar título com nome de arquivo, ambos viram uma chave canônica: sem acentos, minúsculas,
// só letras/dígitos (de qualquer alfabeto), sem prefixo numérico "001 - ".

const FULLWIDTH: Record<string, string> = {
  '⧸': '/', '⧹': '\\', '：': ':', '＊': '*', '？': '?', '＂': '"', '＜': '<', '＞': '>', '｜': '|'
}

export const AUDIO_EXTENSIONS = ['opus', 'm4a', 'mp3', 'webm', 'ogg', 'flac', 'aac', 'wav', 'mka']
/** Extensões de vídeo (webm fica com áudio: é o que downloads antigos de áudio deixavam; o app grava vídeo em mp4/mkv). */
export const VIDEO_EXTENSIONS = ['mp4', 'mkv', 'mov', 'avi', 'm4v']

/** Chave canônica de um texto (título ou nome de arquivo sem extensão). */
export function nameKey(s: string): string {
  return s
    .replace(/[⧸⧹：＊？＂＜＞｜]/g, (c) => FULLWIDTH[c] ?? c)
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Chave de um nome de arquivo: tira a extensão de áudio e o prefixo "001 - " da numeração. */
export function fileKey(fileName: string): string | null {
  const m = fileName.match(/^(.*)\.([a-z0-9]+)$/i)
  if (!m || !AUDIO_EXTENSIONS.includes(m[2].toLowerCase())) return null
  return nameKey(m[1].replace(/^\d{1,4} - /, '')) || null
}

/**
 * Chave de um arquivo de mídia já com o tipo: áudio = `fileKey`; vídeo = "video:" + chave
 * (mesmo formato de `mediaKey` em shared/media.ts, para separar as marcas de áudio e vídeo).
 */
export function mediaFileKey(fileName: string): string | null {
  const audio = fileKey(fileName)
  if (audio) return audio
  const m = fileName.match(/^(.*)\.([a-z0-9]+)$/i)
  if (!m || !VIDEO_EXTENSIONS.includes(m[2].toLowerCase())) return null
  const k = nameKey(m[1].replace(/^\d{1,4} - /, ''))
  return k ? `video:${k}` : null
}
