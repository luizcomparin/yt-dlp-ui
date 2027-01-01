// Sites suportados e o que muda entre eles (ADR 0010, 0011 e 0014). Funções puras, usadas pelo main e pela UI.
// O `videoId` identifica o vídeo no app todo (banco, fila, marcas "baixada"). Os do YouTube são o id puro;
// os de outros sites levam prefixo, porque um código do Instagram também pode ter 11 caracteres.

/** Sites em que cada link é um post com um vídeo (sem playlist): uma extração só, sempre vídeo por padrão. */
export type PostSite = 'instagram' | 'facebook' | 'twitter'
export type Site = 'youtube' | PostSite

export const SITE_NAME: Record<Site, string> = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', twitter: 'X (Twitter)' }

const PREFIX: Record<PostSite, string> = { instagram: 'ig:', facebook: 'fb:', twitter: 'tw:' }
const POST_SITES = Object.keys(PREFIX) as PostSite[]

export const isPostSite = (site: string): site is PostSite => (POST_SITES as string[]).includes(site)

export const siteOf = (videoId: string): Site =>
  POST_SITES.find((s) => videoId.startsWith(PREFIX[s])) ?? 'youtube'

/** Vídeo de um post (Instagram, Facebook, X), e não do YouTube. */
export const isPostVideo = (videoId: string): boolean => siteOf(videoId) !== 'youtube'

export const postVideoId = (site: PostSite, code: string): string => `${PREFIX[site]}${code}`

/** Id usado pelo próprio site (sem o prefixo do app). */
export const siteVideoId = (videoId: string): string => {
  const site = siteOf(videoId)
  return site === 'youtube' ? videoId : videoId.slice(PREFIX[site].length)
}

const WATCH_URL: Record<Site, (id: string) => string> = {
  youtube: (id) => `https://www.youtube.com/watch?v=${id}`,
  instagram: (id) => `https://www.instagram.com/p/${id}/`,
  facebook: (id) => `https://www.facebook.com/watch/?v=${id}`, // serve também para reels
  twitter: (id) => `https://x.com/i/status/${id}` // abre o tweet sem precisar do nome do autor
}

export const watchUrl = (videoId: string): string => WATCH_URL[siteOf(videoId)](siteVideoId(videoId))

const parseUrl = (url: string): URL | null => {
  try {
    return new URL(url.trim())
  } catch {
    return null
  }
}

/** Site de um link; o que não é de um site de posts fica como YouTube. */
export function siteOfUrl(url: string): Site {
  const host = parseUrl(url)?.hostname ?? ''
  if (/^(www\.|m\.)?instagram\.com$/.test(host)) return 'instagram'
  // web., mbasic. e pt-br. são variações do mesmo site; fb.watch é o encurtador
  if (/^((www|m|web|mbasic|[a-z]{2}-[a-z]{2})\.)?facebook\.com$|^fb\.watch$/.test(host)) return 'facebook'
  if (/^((www|m|mobile)\.)?(x|twitter)\.com$/.test(host)) return 'twitter'
  return 'youtube'
}

/** Código do post/reel de um link do Instagram (`/p/`, `/reel/`, `/reels/`, `/tv/`, com ou sem o usuário antes), ou null. */
function instagramCode(url: URL): string | null {
  return url.pathname.match(/^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{5,})\/?$/)?.[1] ?? null
}

/**
 * Id do vídeo de um link do Facebook (`/reel/<id>`, `/watch?v=<id>`, `/<página>/videos/<id>`,
 * `/story.php?story_fbid=<id>`), ou null. Links de compartilhamento não trazem o id: ver `isFacebookShareUrl`.
 */
function facebookCode(url: URL): string | null {
  if (/^\/(?:watch(?:\/live)?|video\.php)\/?$/.test(url.pathname)) return url.searchParams.get('v')?.match(/^\d+$/)?.[0] ?? null
  if (/^\/(?:story|permalink)\.php$/.test(url.pathname)) return url.searchParams.get('story_fbid')?.match(/^\d+$/)?.[0] ?? null
  return url.pathname.match(/^\/(?:reel|[^/]+\/videos(?:\/[^/]+)?)\/(\d+)\/?$/)?.[1] ?? null
}

/** Id do tweet (`/<usuário>/status/<id>`, `/i/status/<id>`, `/i/web/status/<id>`, com ou sem `/video/1`), ou null. */
function twitterCode(url: URL): string | null {
  return url.pathname.match(/^\/(?:i\/web|[^/]+)\/status\/(\d+)(?:\/(?:video|photo)\/\d+)?\/?$/)?.[1] ?? null
}

const POST_CODE: Record<PostSite, (url: URL) => string | null> = { instagram: instagramCode, facebook: facebookCode, twitter: twitterCode }

/** Link de compartilhamento de um vídeo do Facebook (`fb.watch/<código>`, `/share/r|v/<código>`): o id só vem abrindo o link. */
export function isFacebookShareUrl(url: string): boolean {
  const u = parseUrl(url)
  if (!u || siteOfUrl(url) !== 'facebook') return false
  return u.hostname === 'fb.watch' ? /^\/[\w-]+\/?$/.test(u.pathname) : /^\/share\/[rv]\/[\w-]+\/?$/.test(u.pathname)
}

/** `videoId` de um link de post com vídeo (Instagram, Facebook, X), ou null. */
export function parsePostUrl(url: string): string | null {
  const site = siteOfUrl(url)
  const parsed = parseUrl(url)
  if (!parsed || site === 'youtube') return null
  const code = POST_CODE[site](parsed)
  return code && postVideoId(site, code)
}

/** Legenda de um tweet sem os links `t.co` (o da própria mídia vem no fim) e sem os escapes de HTML da API. */
const tweetText = (s: string): string =>
  s.replace(/https?:\/\/t\.co\/\w+/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/**
 * Título de um post: "autor - começo da legenda". O do yt-dlp não serve: no Instagram é "Video by autor",
 * igual para todos; no Facebook não traz o autor e pode vir com contagens. Sem legenda, usa o código do post.
 */
export function postTitle(site: PostSite, author: string | null, caption: string | null, code: string): string {
  const MAX = 80
  const lines = (site === 'twitter' ? tweetText(caption ?? '') : (caption ?? '')).split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim())
  const chars = [...(lines.find((l) => /[\p{L}\p{N}]/u.test(l)) ?? '')] // por caractere: não corta um emoji ao meio
  const text = chars.length > MAX ? `${chars.slice(0, MAX).join('').trimEnd()}…` : chars.join('')
  return `${author ?? SITE_NAME[site]} - ${text || code}`
}

/** Nome do arquivo (sem extensão nem numeração) que o app espera para o vídeo; ver `siteTemplate`. */
export const fileTitle = (videoId: string, title: string): string =>
  isPostVideo(videoId) ? `${title} [${siteVideoId(videoId)}]` : title

/**
 * Template de nome (`-o`) para o site. Nos sites de posts, acrescenta o código do post: legendas repetidas do
 * mesmo autor dariam o mesmo nome, e o yt-dlp pularia o segundo vídeo achando que já foi baixado.
 */
export function siteTemplate(videoId: string, template: string): string {
  if (!isPostVideo(videoId) || template.includes('%(id)')) return template
  const ext = '.%(ext)s'
  return template.endsWith(ext) ? `${template.slice(0, -ext.length)} [%(id)s]${ext}` : `${template} [%(id)s]`
}
