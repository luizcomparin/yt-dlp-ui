import { describe, expect, it, vi } from 'vitest'
import { resolveShareUrl } from './share'

const SHARE = 'https://www.facebook.com/share/r/1CjRi8rC7c/'

/** `fetch` falso: endereço → `Location` (ou status sem redirecionamento). */
const site = (map: Record<string, string | number>) =>
  vi.fn(async (url: string | URL | Request) => {
    const to = map[String(url)]
    return typeof to === 'string' ? new Response(null, { status: 302, headers: { location: to } }) : new Response('', { status: to ?? 404 })
  })

describe('resolveShareUrl', () => {
  // destinos reais (2026-12-29)
  it.each([
    [SHARE, 'https://www.facebook.com/reel/2372125616952366/?rdid=x&share_url=y', 'fb:2372125616952366'],
    ['https://fb.watch/HxPu0fSyeH/', 'https://www.facebook.com/watch/?v=1561665975384013&ref=sharing', 'fb:1561665975384013'],
    ['https://fb.watch/ppzUOLnyCy/', 'https://www.facebook.com/iltms/videos/2069599056721645/?ref=sharing', 'fb:2069599056721645'],
    ['https://www.facebook.com/share/v/1JudTFVg5h/', 'https://www.facebook.com/story.php?story_fbid=1720321322579856&id=100044966566880', 'fb:1720321322579856']
  ])('%s → %s', async (from, to, videoId) => {
    expect(await resolveShareUrl(from, undefined, site({ [from]: to }))).toEqual({ videoId })
  })

  it('segue de um link de compartilhamento para outro', async () => {
    const f = site({ 'https://m.facebook.com/share/r/1CjRi8rC7c/': SHARE, [SHARE]: '/reel/2372125616952366/' })
    expect(await resolveShareUrl('https://m.facebook.com/share/r/1CjRi8rC7c/', undefined, f)).toEqual({ videoId: 'fb:2372125616952366' })
  })

  it('link expirado (cai em /watch/ ou não redireciona) → não é um vídeo', async () => {
    const url = 'https://fb.watch/q7AFttyagv/'
    expect(await resolveShareUrl(url, undefined, site({ [url]: 'https://www.facebook.com/watch/' }))).toMatchObject({ error: expect.stringMatching(/não leva a um vídeo/), rateLimited: false })
    expect(await resolveShareUrl(SHARE, undefined, site({ [SHARE]: 200 }))).toMatchObject({ error: expect.stringMatching(/não leva a um vídeo/) })
  })

  it('não segue para fora do Facebook', async () => {
    const f = site({ [SHARE]: 'https://exemplo.com/reel/123456/' })
    expect(await resolveShareUrl(SHARE, undefined, f)).toHaveProperty('error')
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('para num ciclo de redirecionamentos', async () => {
    const f = site({ [SHARE]: SHARE })
    expect(await resolveShareUrl(SHARE, undefined, f)).toHaveProperty('error')
    expect(f).toHaveBeenCalledTimes(4)
  })

  it('429 é bloqueio; sem rede é erro com texto próprio', async () => {
    expect(await resolveShareUrl(SHARE, undefined, site({ [SHARE]: 429 }))).toMatchObject({ rateLimited: true })
    const offline = vi.fn(async () => Promise.reject(new Error('fetch failed')))
    expect(await resolveShareUrl(SHARE, undefined, offline)).toMatchObject({ error: expect.stringMatching(/conexão/), rateLimited: false })
  })
})
