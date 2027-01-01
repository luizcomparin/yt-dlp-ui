import { describe, expect, it } from 'vitest'
import { formatCookies, loginSites, mergeCookies, parseCookies, savedSites, siteOfDomain, withoutSite } from './netscape'

const NOW = 1_800_000_000_000
const LATER = 1_900_000_000
const line = (domain: string, name: string, value = 'v', expires: number | string = LATER): string =>
  [domain, 'TRUE', '/', 'TRUE', expires, name, value].join('\t')
const parse = (...lines: string[]) => parseCookies(lines.join('\n'))
const values = (cs: ReturnType<typeof parseCookies>) => cs.map((c) => c.line.split('\t').slice(5).join('='))

describe('parseCookies', () => {
  it('lê cookies, inclusive #HttpOnly_, e ignora comentários e linhas inválidas', () => {
    const text = ['# Netscape HTTP Cookie File', '', `#HttpOnly_${line('.x.com', 'auth_token')}`, `# ${line('.x.com', 'comentario')}`, line('.x.com', 'ct0', ''), 'texto qualquer', '.x.com\tTRUE\t/'].join('\r\n')
    expect(parseCookies(text).map((c) => c.name)).toEqual(['auth_token', 'ct0'])
  })
  it('validade fracionada ou negativa vira inteiro; vazia = sessão', () => {
    expect(parse(line('.x.com', 'a', 'v', '1900000000.52'), line('.x.com', 'b', 'v', -1), line('.x.com', 'c', 'v', '')).map((c) => c.expires)).toEqual([LATER, 0, 0])
  })
  it('o que é gravado é lido de volta igual', () => {
    const cookies = parse(`#HttpOnly_${line('.x.com', 'auth_token')}`, line('.x.com', 'vazio', ''))
    expect(parseCookies(formatCookies(cookies))).toEqual(cookies)
  })
})

it('siteOfDomain não confunde domínios parecidos', () => {
  expect(siteOfDomain('.x.com')).toBe('twitter')
  expect(siteOfDomain('www.instagram.com')).toBe('instagram')
  expect(siteOfDomain('.netflix.com')).toBeNull()
  expect(siteOfDomain('x.com.exemplo.net')).toBeNull()
})

describe('mergeCookies', () => {
  const stored = parse(line('.x.com', 'auth_token', 'velho'), line('.x.com', 'ct0', 'velho'), line('.instagram.com', 'sessionid', 'ig'))

  it('colar um site troca só os dele', () => {
    const m = mergeCookies(stored, parse(line('.x.com', 'auth_token', 'novo')), NOW)
    expect(m.saved).toEqual(['twitter'])
    expect(values(m.cookies)).toEqual(['sessionid=ig', 'auth_token=novo'])
  })
  it('vários sites de uma vez; os não suportados ficam de fora', () => {
    const m = mergeCookies([], parse(line('.facebook.com', 'xs'), line('.youtube.com', 'SAPISID'), line('.banco.com.br', 'sessao')), NOW)
    expect(m.saved).toEqual(['youtube', 'facebook'])
    expect(m.cookies.map((c) => c.name)).toEqual(['xs', 'SAPISID'])
  })
  it('sem login, ou com login vencido, não substitui o que funciona', () => {
    for (const pasted of [parse(line('.x.com', 'guest_id')), parse(line('.x.com', 'auth_token', 'novo', 1_700_000_000))]) {
      const m = mergeCookies(stored, pasted, NOW)
      expect(m).toMatchObject({ saved: [], noLogin: ['twitter'] })
      expect(m.cookies).toEqual(stored)
    }
  })
})

it('loginSites informa validade, sessão e vencidos; withoutSite remove só um', () => {
  const cookies = parse(line('.x.com', 'auth_token'), line('.instagram.com', 'sessionid', 'v', 0), line('.facebook.com', 'xs', 'v', 1_700_000_000), line('.youtube.com', 'PREF'))
  expect(loginSites(cookies, NOW)).toEqual([
    { site: 'instagram', expires: null, expired: false },
    { site: 'facebook', expires: 1_700_000_000_000, expired: true },
    { site: 'twitter', expires: LATER * 1000, expired: false }
  ])
  expect(loginSites(withoutSite(cookies, 'twitter'), NOW).map((s) => s.site)).toEqual(['instagram', 'facebook'])
})

it('savedSites: login colado que sumiu do arquivo conta como vencido; cookies de visitante não', () => {
  const cookies = parse(line('.x.com', 'guest_id'), line('.instagram.com', 'sessionid'), line('.youtube.com', 'PREF'))
  expect(savedSites(cookies, ['twitter', 'instagram'], NOW)).toEqual([
    { site: 'instagram', expires: LATER * 1000, expired: false },
    { site: 'twitter', expires: null, expired: true }
  ])
})
