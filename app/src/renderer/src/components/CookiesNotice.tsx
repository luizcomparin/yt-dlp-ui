import { useState } from 'react'
import { SITE_NAME } from '@shared/sites'
import { useExpiredLogins } from '@renderer/store/cookies'
import { Icon, ui } from './ui'

/** Faixa abaixo do cabeçalho: o login de um site, nos cookies colados, venceu. Dispensar vale até reabrir o app. */
export function CookiesNotice({ onOpen }: { onOpen(): void }) {
  const expired = useExpiredLogins()
  const [dismissed, setDismissed] = useState('')
  const key = expired.map((s) => s.site).join()
  if (!key || key === dismissed) return null

  const names = new Intl.ListFormat('pt-BR').format(expired.map((s) => SITE_NAME[s.site]))
  return (
    <div className="flex items-center gap-2 border-b border-amber-400/20 bg-amber-400/8 px-4 py-1.5 text-xs text-amber-200" role="status">
      <Icon name="alert" />
      <span className="min-w-0 flex-1">
        {expired.length === 1 ? 'O login' : 'Os logins'} de {names} nos cookies {expired.length === 1 ? 'expirou' : 'expiraram'}. O que exige conta pode falhar até você colar os cookies de novo.
      </span>
      <button className={ui.btn} onClick={onOpen}>Atualizar cookies</button>
      <button className={ui.ghost} onClick={() => setDismissed(key)} title="Dispensar até reabrir o app" aria-label="Dispensar aviso de cookies"><Icon name="x" /></button>
    </div>
  )
}
