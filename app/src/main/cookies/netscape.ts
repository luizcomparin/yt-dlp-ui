import type { SavedCookieSite } from '@shared/ipc'
import type { Site } from '@shared/sites'

// Cookies no formato Netscape (cookies.txt): uma linha por cookie, com o domínio nela. Por isso um arquivo só
// serve para vários sites, e colar os de um site troca apenas os dele. Funções puras.

export interface Cookie {
  domain: string
  /** Segundos (Unix); 0 = cookie de sessão, sem validade. */
  expires: number
  name: string
  line: string
}

const DOMAINS: Record<Site, string[]> = {
  youtube: ['youtube.com'],
  instagram: ['instagram.com'],
  facebook: ['facebook.com'],
  twitter: ['x.com', 'twitter.com']
}
const SITES = Object.keys(DOMAINS) as Site[]

/** Cookie que só existe com a conta conectada. Sem ele, os outros não servem para nada. */
const LOGIN: Record<Site, string[]> = {
  youtube: ['SAPISID', '__Secure-3PAPISID'],
  instagram: ['sessionid'],
  facebook: ['xs'],
  twitter: ['auth_token']
}

export function siteOfDomain(domain: string): Site | null {
  const d = domain.replace(/^\./, '').toLowerCase()
  return SITES.find((s) => DOMAINS[s].some((base) => d === base || d.endsWith(`.${base}`))) ?? null
}

/** Lê as linhas válidas; comentários e o que não for cookie ficam de fora. */
export function parseCookies(text: string): Cookie[] {
  const out: Cookie[] = []
  for (const raw of text.split(/\r?\n/)) {
    // "#HttpOnly_" marca um cookie de verdade; qualquer outro "#" é comentário
    const fields = raw.replace(/^\s*#HttpOnly_/, '').split('\t')
    if (fields.length !== 7 || fields[0].startsWith('#')) continue
    const [domain, sub, path, secure, validity, name, value] = fields.map((f) => f.trim())
    if (!domain || !name || !/^(TRUE|FALSE)$/i.test(sub) || !/^(TRUE|FALSE)$/i.test(secure)) continue
    const expires = Math.max(0, Math.floor(Number(validity) || 0)) // o yt-dlp só aceita inteiros
    out.push({ domain, expires, name, line: [domain, sub.toUpperCase(), path, secure.toUpperCase(), expires, name, value].join('\t') })
  }
  return out
}

export const formatCookies = (cookies: Cookie[]): string =>
  ['# Netscape HTTP Cookie File', ...cookies.map((c) => c.line), ''].join('\n')

/** Sites com login nos cookies e até quando ele vale. */
export function loginSites(cookies: Cookie[], now = Date.now()): SavedCookieSite[] {
  return SITES.flatMap((site) => {
    const login = cookies.filter((c) => siteOfDomain(c.domain) === site && LOGIN[site].includes(c.name))
    if (!login.length) return []
    const expires = login.some((c) => c.expires === 0) ? null : Math.max(...login.map((c) => c.expires)) * 1000
    return [{ site, expires, expired: expires != null && expires <= now }]
  })
}

/**
 * `loginSites` mais os logins já colados (`known`) que sumiram do arquivo, como vencidos: quando o site encerra a
 * sessão, o yt-dlp apaga o cookie. Sem `known` não dá para saber, pois ele também grava cookies de visitante.
 */
export function savedSites(cookies: Cookie[], known: Site[], now = Date.now()): SavedCookieSite[] {
  const found = loginSites(cookies, now)
  return SITES.flatMap((site) => found.find((s) => s.site === site) ?? (known.includes(site) ? [{ site, expires: null, expired: true }] : []))
}

export const withoutSite = (cookies: Cookie[], site: Site): Cookie[] => cookies.filter((c) => siteOfDomain(c.domain) !== site)

export interface Merge {
  cookies: Cookie[]
  saved: Site[]
  /** Sites colados sem login válido: ignorados, para não trocar um login que funciona por cookies que não servem. */
  noLogin: Site[]
}

/** Soma os cookies colados aos guardados: cada site colado com login substitui os dele; o resto não muda. */
export function mergeCookies(stored: Cookie[], pasted: Cookie[], now = Date.now()): Merge {
  const present = SITES.filter((s) => pasted.some((c) => siteOfDomain(c.domain) === s))
  const valid = loginSites(pasted, now).filter((s) => !s.expired).map((s) => s.site)
  const saved = present.filter((s) => valid.includes(s))
  const take = (c: Cookie): boolean => saved.includes(siteOfDomain(c.domain) as Site)
  return { cookies: [...stored.filter((c) => !take(c)), ...pasted.filter(take)], saved, noLogin: present.filter((s) => !valid.includes(s)) }
}
