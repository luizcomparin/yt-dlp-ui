import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { clipboard } from 'electron'
import type { CookiesTestResult, SavedCookies } from '@shared/ipc'
import { SITE_NAME, type Site } from '@shared/sites'
import { cookiesFile } from '../paths'
import { cookiesInUse } from '../runner'
import { getSettings, updateSettings } from '../settings/store'
import { formatCookies, mergeCookies, parseCookies, savedSites, withoutSite, type Cookie } from './netscape'

// Cookies colados pelo usuário (R12), num cookies.txt do app. O conteúdo não passa pela janela nem vai para logs.

const read = (): Cookie[] => {
  try {
    return parseCookies(readFileSync(cookiesFile(), 'utf8'))
  } catch {
    return [] // ainda não existe
  }
}

function write(cookies: Cookie[]): void {
  const temp = `${cookiesFile()}.tmp`
  writeFileSync(temp, formatCookies(cookies), { encoding: 'utf8', mode: 0o600 })
  renameSync(temp, cookiesFile())
}

/** O yt-dlp regrava o arquivo ao terminar: mudar agora seria desfeito pelo que estiver rodando. */
function assertFree(): void {
  if (cookiesInUse()) throw new Error('Há downloads ou consultas usando os cookies. Espere terminarem (ou pause a fila) e tente de novo.')
}

let lastRead: Cookie[] | null = null

export function savedCookies(): SavedCookies {
  // com um yt-dlp em andamento o arquivo pode estar pela metade: um login pareceria encerrado
  if (!lastRead || !cookiesInUse()) lastRead = read()
  const known = getSettings().cookiesLogins
  const sites = savedSites(lastRead, known)
  // inclui os colados antes de existir `cookiesLogins`
  if (sites.length !== known.length) updateSettings({ cookiesLogins: sites.map((s) => s.site) })
  return { file: cookiesFile(), sites }
}

const names = (sites: Site[]): string => sites.map((s) => SITE_NAME[s]).join(', ')

/** Guarda os cookies da área de transferência e passa a usá-los. */
export async function pasteCookies(): Promise<CookiesTestResult> {
  assertFree()
  const pasted = parseCookies(await clipboard.readText())
  if (!pasted.length) {
    return { ok: false, message: 'O que está copiado não são cookies no formato Netscape (cookies.txt). Exporte nesse formato, copie tudo e tente de novo.' }
  }
  const { cookies, saved, noLogin } = mergeCookies(read(), pasted)
  const ignored = noLogin.length ? `${names(noLogin)}: sem login válido nos cookies copiados. Entre na conta no navegador e exporte de novo.` : ''
  if (!saved.length) {
    return { ok: false, message: ignored || 'Os cookies copiados não são de um site suportado (YouTube, Instagram, Facebook ou X).' }
  }
  write(cookies)
  lastRead = cookies
  updateSettings({ cookiesBrowser: '', cookiesFile: cookiesFile() })
  return { ok: true, message: `Cookies salvos: ${names(saved)}.${ignored ? ` Ignorado: ${ignored}` : ''}` }
}

export function removeCookies(site: Site): SavedCookies {
  assertFree()
  const rest = withoutSite(read(), site)
  const logins = getSettings().cookiesLogins.filter((s) => s !== site)
  lastRead = rest
  updateSettings({ cookiesLogins: logins })
  if (savedSites(rest, logins).length) write(rest)
  else {
    rmSync(cookiesFile(), { force: true })
    if (getSettings().cookiesFile === cookiesFile()) updateSettings({ cookiesFile: '' })
  }
  return savedCookies()
}
