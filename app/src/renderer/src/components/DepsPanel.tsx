import { useDeps } from '@renderer/store/deps'
import { formatBytes } from '@renderer/lib/format'
import { ui } from './ui'

const SOURCE_LABEL = { managed: 'gerenciado pelo app', system: 'do sistema', custom: 'customizado' } as const

/** Conteúdo da aba "Dependências" das Configurações. */
export function DepsPanel() {
  // a verificação inicial é feita pelo App (para saber se faltam dependências mesmo com o modal fechado)
  const { statuses, loading, progress, message, refresh, install, installAll, updateYtdlp } = useDeps()
  const missing = statuses.filter((d) => !d.installed)
  const anyBusy = statuses.some((d) => {
    const phase = progress[d.name]?.phase
    return phase === 'downloading' || phase === 'extracting'
  })

  return (
    <div>
      <div className="flex items-center gap-2 py-2">
        {missing.length > 0 && (
          <button
            className={ui.primary}
            disabled={anyBusy || loading}
            onClick={() => void installAll()}
            title={`Baixa e instala: ${missing.map((d) => d.name).join(', ')}`}
          >
            {anyBusy ? 'Instalando…' : `Instalar tudo (${missing.map((d) => d.name).join(', ')})`}
          </button>
        )}
        <span className="flex-1" />
        <button className={ui.btn} onClick={() => void refresh()} disabled={loading}>
          {loading ? 'Verificando…' : 'Verificar de novo'}
        </button>
      </div>

      {statuses.map((d) => {
        const p = progress[d.name]
        const busy = p && (p.phase === 'downloading' || p.phase === 'extracting')
        return (
          <div key={d.name} className="flex items-start gap-3 border-b border-white/6 py-3.5 last:border-0">
            <span className={`mt-1.5 size-2 shrink-0 rounded-full ${d.unresponsive ? 'bg-amber-400' : d.installed ? 'bg-emerald-500' : 'bg-rose-500'}`} />
            <div className="min-w-0 flex-1 text-xs">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 text-[13px] font-semibold text-white/90">{d.name}</span>
                <span className="truncate text-white/50" title={d.version ?? ''}>{d.version ?? (d.unresponsive ? 'instalado, mas não respondeu' : 'não encontrado')}</span>
              </div>
              {d.path && (
                <div className="mt-0.5 truncate font-mono text-[11px] text-white/35" title={d.path}>
                  {d.source && <span className="font-sans">{SOURCE_LABEL[d.source]} · </span>}
                  {d.path}
                </div>
              )}
              {d.error && <div className={`mt-0.5 ${d.unresponsive ? 'text-amber-300' : 'text-rose-400'}`}>{d.error}</div>}
              {busy && (
                <div className="mt-0.5 text-blue-300">
                  {p.phase === 'extracting' ? 'extraindo…' : `baixando ${formatBytes(p.received)}${p.total ? ` / ${formatBytes(p.total)}` : ''}`}
                </div>
              )}
            </div>
            <div className="flex shrink-0 gap-1.5">
              {d.name === 'yt-dlp' && d.source === 'managed' && (
                <button className={ui.btn} onClick={() => void updateYtdlp()}>Atualizar</button>
              )}
              {(!d.installed || d.source === 'managed') && (
                <button className={d.installed ? ui.btn : ui.primary} disabled={busy} onClick={() => void install(d.name)}>
                  {d.installed ? 'Reinstalar' : 'Instalar'}
                </button>
              )}
            </div>
          </div>
        )
      })}

      {message && <pre className="mt-2 max-h-32 overflow-auto rounded-md bg-black/30 p-2 text-[11px] whitespace-pre-wrap text-white/60">{message}</pre>}
    </div>
  )
}
