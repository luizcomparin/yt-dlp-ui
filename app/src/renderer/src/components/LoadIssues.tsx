import { useMemo } from 'react'
import { isHeld, usePlaylist } from '@renderer/store/playlist'
import { Icon, ui } from './ui'

/** Links que não entraram na lista: os que falharam e os segurados porque o site bloqueou. */
export function LoadIssues() {
  const failed = usePlaylist((s) => s.failed)
  const pending = usePlaylist((s) => s.pending)
  const blocked = usePlaylist((s) => s.blocked)
  const sources = usePlaylist((s) => s.sources)
  const { retryFailed, dismissFailed } = usePlaylist.getState()
  const held = useMemo(() => pending.filter((p) => isHeld({ blocked, sources }, p)), [pending, blocked, sources])
  const details = failed.flatMap((f) => (f.detail ? [f.detail] : []))
  if (!failed.length && !held.length) return null

  return (
    <div className="space-y-2 text-xs" role="alert">
      {held.length > 0 && (
        <div className="text-amber-300/90">
          {Object.values(blocked).map((message) => (
            <div key={message}>{message}</div>
          ))}
          <div className="mt-1 font-semibold">{held.length === 1 ? '1 link em espera:' : `${held.length} links em espera:`}</div>
          <ul className="max-h-24 overflow-auto font-mono text-[11px] text-white/55">
            {held.map((p) => (
              <li key={p.url} className="truncate" title={p.url}>{p.url}</li>
            ))}
          </ul>
        </div>
      )}
      {failed.length > 0 && (
        <div className="text-rose-300">
          <div className="font-semibold">{failed.length === 1 ? '1 link não carregou:' : `${failed.length} links não carregaram:`}</div>
          <ul className="max-h-32 space-y-1 overflow-auto">
            {failed.map((f) => (
              <li key={f.url}>
                <div className="truncate font-mono text-[11px] text-white/55" title={f.url}>{f.title ?? f.url}</div>
                {f.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {details.length > 0 && (
        <details className="text-[11px] text-white/45">
          <summary className="cursor-pointer">detalhes técnicos das falhas ({details.length})</summary>
          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap">{details.join('\n\n')}</pre>
        </details>
      )}
      <div className="flex gap-2">
        <button className={ui.ghost} onClick={retryFailed}>
          <Icon name="retry" /> Tentar de novo
        </button>
        <button className={ui.ghost} onClick={dismissFailed} title="Descarta esses links">
          <Icon name="x" /> Dispensar
        </button>
      </div>
    </div>
  )
}
