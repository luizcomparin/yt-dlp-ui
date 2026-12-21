import { useEffect, useState } from 'react'

/**
 * `on` só vira true depois de `ms` ligado. Evita indicador de carregamento piscando em operações rápidas
 * (ex.: restaurar a sessão do cache, que leva milissegundos).
 */
export function useDelayed(on: boolean, ms = 300): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!on) {
      setShown(false)
      return
    }
    const t = setTimeout(() => setShown(true), ms)
    return () => clearTimeout(t)
  }, [on, ms])
  return on && shown
}
