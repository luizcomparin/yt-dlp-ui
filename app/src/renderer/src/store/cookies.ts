import { create } from 'zustand'
import type { SavedCookies, SavedCookieSite } from '@shared/ipc'
import { useSettings } from './settings'

/** O login pode vencer, ou o site encerrar a sessão, com o app aberto. */
const RECHECK_MS = 5 * 60 * 1000

interface CookiesState {
  saved: SavedCookies | null
  refresh(): Promise<void>
}

/** Cookies colados: sites com login e validade (fonte da verdade: cookies.txt no main). */
export const useCookies = create<CookiesState>((set) => ({
  saved: null,
  refresh: async () => set({ saved: await window.api.cookies.saved() })
}))

export function bindCookiesRefresh(): void {
  const refresh = (): void => void useCookies.getState().refresh()
  refresh()
  setInterval(refresh, RECHECK_MS)
  window.addEventListener('focus', refresh)
}

const NONE: SavedCookieSite[] = []

/** Logins vencidos, só quando os cookies colados são os usados (não o navegador nem outro arquivo). */
export function useExpiredLogins(): SavedCookieSite[] {
  const saved = useCookies((s) => s.saved)
  const inUse = useSettings((s) => !!saved && !s.settings?.cookiesBrowser && s.settings?.cookiesFile === saved.file)
  return saved && inUse ? saved.sites.filter((s) => s.expired) : NONE
}
