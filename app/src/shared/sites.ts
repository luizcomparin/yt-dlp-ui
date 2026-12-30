// Sites suportados e o que muda entre eles (ADR 0010). Funções puras, usadas pelo main e pela UI.
// O `videoId` identifica o vídeo no app todo (banco, fila, marcas "baixada"). Os do YouTube são o id puro;
// os de outros sites levam prefixo, porque um código do Instagram também pode ter 11 caracteres.

export type Site = 'youtube' | 'instagram'

export const SITE_NAME: Record<Site, string> = { youtube: 'YouTube', instagram: 'Instagram' }

const IG_PREFIX = 'ig:'

export const siteOf = (videoId: string): Site => (videoId.startsWith(IG_PREFIX) ? 'instagram' : 'youtube')

export const instagramVideoId = (code: string): string => `${IG_PREFIX}${code}`

/** Id usado pelo próprio site (sem o prefixo do app). */
export const siteVideoId = (videoId: string): string => (siteOf(videoId) === 'instagram' ? videoId.slice(IG_PREFIX.length) : videoId)

export const watchUrl = (videoId: string): string =>
  siteOf(videoId) === 'instagram'
    ? `https://www.instagram.com/p/${siteVideoId(videoId)}/`
    : `https://www.youtube.com/watch?v=${videoId}`

const parseUrl = (url: string): URL | null => {
  try {
    return new URL(url.trim())
  } catch {
    return null
  }
}

export const isInstagramUrl = (url: string): boolean => /^(www\.|m\.)?instagram\.com$/.test(parseUrl(url)?.hostname ?? '')

/** Código do post/reel de um link do Instagram (`/p/`, `/reel/`, `/reels/`, `/tv/`, com ou sem o usuário antes), ou null. */
export function parseInstagramUrl(url: string): string | null {
  if (!isInstagramUrl(url)) return null
  return parseUrl(url)?.pathname.match(/^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{5,})\/?$/)?.[1] ?? null
}

/**
 * Título de um post: "autor - começo da legenda". O yt-dlp só dá "Video by autor", igual para todos os
 * vídeos do mesmo autor. Sem legenda, usa o código do post.
 */
export function instagramTitle(author: string | null, caption: string | null, code: string): string {
  const MAX = 80
  const lines = (caption ?? '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim())
  const chars = [...(lines.find((l) => /[\p{L}\p{N}]/u.test(l)) ?? '')] // por caractere: não corta um emoji ao meio
  const text = chars.length > MAX ? `${chars.slice(0, MAX).join('').trimEnd()}…` : chars.join('')
  return `${author ?? 'Instagram'} - ${text || code}`
}

/** Nome do arquivo (sem extensão nem numeração) que o app espera para o vídeo; ver `siteTemplate`. */
export const fileTitle = (videoId: string, title: string): string =>
  siteOf(videoId) === 'instagram' ? `${title} [${siteVideoId(videoId)}]` : title

/**
 * Template de nome (`-o`) para o site. No Instagram, acrescenta o código do post: legendas repetidas do
 * mesmo autor dariam o mesmo nome, e o yt-dlp pularia o segundo vídeo achando que já foi baixado.
 */
export function siteTemplate(videoId: string, template: string): string {
  if (siteOf(videoId) !== 'instagram' || template.includes('%(id)')) return template
  const ext = '.%(ext)s'
  return template.endsWith(ext) ? `${template.slice(0, -ext.length)} [%(id)s]${ext}` : `${template} [%(id)s]`
}
