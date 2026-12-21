import { useCallback, useEffect, useState } from 'react'
import type { UpdateCheck } from '@shared/ipc'
import { usePersistentState } from '../lib/usePersistentState'

/** Primeira verificação alguns segundos após abrir (não disputa com o início do app). */
const FIRST_CHECK_MS = 5_000
/** O app pode ficar aberto por dias: verifica de novo a cada 6 h. */
const RECHECK_MS = 6 * 60 * 60 * 1000

const link = 'underline underline-offset-2'

/**
 * Aviso de versão nova no rodapé (ver docs/modulos/update.md).
 * Automático: só aparece se houver versão nova não ignorada; erros de rede ficam em silêncio.
 * Manual ("verificar atualizações"): mostra o resultado, inclusive "já está na mais recente" e erros.
 */
export function UpdateNotice() {
  const [check, setCheck] = useState<UpdateCheck | null>(null)
  const [checking, setChecking] = useState(false)
  /** Mostra o resultado mesmo sem versão nova (verificação pedida pelo usuário). */
  const [manual, setManual] = useState(false)
  const [ignored, setIgnored] = usePersistentState<string | null>('update.ignoredVersion', null)

  const run = useCallback(async (byUser: boolean) => {
    setChecking(true)
    try {
      setCheck(await window.api.update.check())
      setManual(byUser)
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    const first = setTimeout(() => void run(false), FIRST_CHECK_MS)
    const again = setInterval(() => void run(false), RECHECK_MS)
    return () => {
      clearTimeout(first)
      clearInterval(again)
    }
  }, [run])

  // o resultado manual some sozinho depois de um tempo
  useEffect(() => {
    if (!manual || check?.status === 'available') return
    const t = setTimeout(() => setManual(false), 8_000)
    return () => clearTimeout(t)
  }, [manual, check])

  if (checking) return <span className="text-white/40">verificando atualizações…</span>

  if (check?.status === 'available' && (manual || check.latest !== ignored)) {
    const date = check.publishedAt ? new Date(check.publishedAt).toLocaleDateString('pt-BR') : null
    return (
      <span className="flex items-center gap-3" role="status">
        <span className="flex items-center gap-1.5 text-white/80">
          <span className="size-1.5 rounded-full bg-blue-500" />
          v{check.latest} disponível{date && <span className="text-white/35"> ({date})</span>}
        </span>
        <button
          className={`${link} text-blue-400 hover:text-blue-300`}
          onClick={() => void window.api.update.open('download')}
          title="Baixa a versão nova no navegador. Feche o app e rode o arquivo baixado: suas configurações e o histórico são mantidos."
        >
          baixar
        </button>
        <button className={`${link} text-blue-400 hover:text-blue-300`} onClick={() => void window.api.update.open('page')} title="Abre a página do release no GitHub">
          ver release
        </button>
        <button
          className={`${link} text-white/45 hover:text-white/70`}
          onClick={() => {
            setIgnored(check.latest)
            setManual(false)
          }}
          title="Não avisar mais sobre esta versão (o aviso volta quando sair a próxima)"
        >
          ignorar esta versão
        </button>
      </span>
    )
  }

  if (manual && check?.status === 'up-to-date') return <span className="text-white/50">Você está na versão mais recente.</span>
  if (manual && check?.status === 'error') {
    return <span className="text-rose-300/80">Não foi possível verificar: {check.message}.</span>
  }

  return (
    <button className="text-white/40 hover:text-white/70 hover:underline" onClick={() => void run(true)}>
      verificar atualizações
    </button>
  )
}
