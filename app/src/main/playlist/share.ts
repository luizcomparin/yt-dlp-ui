import { isFacebookShareUrl, parsePostUrl } from '@shared/sites'

// Links de compartilhamento do Facebook (fb.watch, /share/r|v/): não trazem o id do vídeo, só um
// redirecionamento o revela (ADR 0012).

const MAX_HOPS = 4
const TIMEOUT_MS = 15_000

export type ShareResult = { videoId: string } | { error: string; detail: string; rateLimited: boolean }

const NOT_VIDEO =
  'Esse link de compartilhamento do Facebook não leva a um vídeo público. Ele pode ter sido removido, ser privado ou não ser um vídeo.'

/**
 * Segue o link até o endereço do vídeo e devolve o `videoId`. Lê só o cabeçalho `Location` (não abre a
 * página) e só continua em outro link de compartilhamento do Facebook.
 * Sem `User-Agent` de navegador: com ele, o Facebook responde 400 a quem não é um navegador de verdade.
 */
export async function resolveShareUrl(url: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<ShareResult> {
  let next = url.trim()
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  try {
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const res = await fetcher(next, { redirect: 'manual', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
      void res.body?.cancel()
      if (res.status === 429) {
        return { error: '', detail: `${next}: HTTP Error 429: Too Many Requests`, rateLimited: true }
      }
      const location = res.headers.get('location')
      if (!location) return { error: NOT_VIDEO, detail: `${next}: HTTP ${res.status}, sem redirecionamento`, rateLimited: false }
      next = new URL(location, next).href
      const videoId = parsePostUrl(next)
      if (videoId) return { videoId }
      if (!isFacebookShareUrl(next)) break
    }
    return { error: NOT_VIDEO, detail: `${url} levou a ${next}`, rateLimited: false }
  } catch (e) {
    return { error: 'Não foi possível abrir o link de compartilhamento do Facebook. Verifique a conexão e tente de novo.', detail: `${next}: ${(e as Error).message}`, rateLimited: false }
  }
}
