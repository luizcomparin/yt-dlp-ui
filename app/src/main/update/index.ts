import { app, shell } from 'electron'
import type { UpdateCheck } from '@shared/ipc'
import { isNewer } from '@shared/version'

// Aviso de versão nova: consulta o último release do GitHub. Não baixa nem instala nada,
// só abre o link do instalador no navegador. Ver docs/modulos/update.md

const REPO = 'luizcomparin/yt-dlp-ui'
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`
const RELEASES_URL = `https://github.com/${REPO}/releases`
const TIMEOUT_MS = 10_000

/** Nome fixo do arquivo no release, conforme a forma como o app está rodando. */
function assetName(): string {
  // o portable do electron-builder define esta variável
  return process.env.PORTABLE_EXECUTABLE_FILE ? 'yt-dlp-ui-portable.exe' : 'yt-dlp-ui-setup.exe'
}

interface GithubRelease {
  tag_name: string
  html_url: string
  published_at: string | null
  assets: Array<{ name: string; browser_download_url: string }>
}

/** Últimos links válidos (o renderer só pede "abrir"; nunca passa a URL). */
let lastLinks: { download: string; page: string } | null = null

export async function checkForUpdate(): Promise<UpdateCheck> {
  const current = app.getVersion()
  try {
    const res = await fetch(API_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'yt-dlp-ui' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    // 404 = ainda não há release publicado
    if (res.status === 404) return { status: 'up-to-date', current }
    if (!res.ok) {
      const limited = res.status === 403 || res.status === 429
      return { status: 'error', current, message: limited ? 'limite de consultas do GitHub atingido; tente mais tarde' : `GitHub respondeu HTTP ${res.status}` }
    }
    const rel = (await res.json()) as GithubRelease
    const latest = rel.tag_name.replace(/^v/, '')
    if (!isNewer(latest, current)) return { status: 'up-to-date', current, latest }

    const asset = rel.assets.find((a) => a.name === assetName())
    lastLinks = {
      download: asset?.browser_download_url ?? rel.html_url,
      page: rel.html_url || RELEASES_URL
    }
    return { status: 'available', current, latest, publishedAt: rel.published_at }
  } catch (e) {
    const err = e as Error
    const message = err.name === 'TimeoutError' ? 'sem resposta do GitHub' : 'sem conexão com o GitHub'
    return { status: 'error', current, message }
  }
}

/** Abre no navegador o instalador (`download`) ou a página do release (`page`) da última verificação. */
export async function openUpdate(target: 'download' | 'page'): Promise<void> {
  const url = lastLinks?.[target] ?? RELEASES_URL
  // só links do próprio repositório
  if (url.startsWith(`https://github.com/${REPO}/`)) await shell.openExternal(url)
}
