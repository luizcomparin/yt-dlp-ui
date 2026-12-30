import type { NumberMode } from '@shared/ipc'
import { PROFILES } from '@shared/antiblock'
import { numberPrefix } from '@shared/tracks'
import { useSettings } from '@renderer/store/settings'
import { useDeps } from '@renderer/store/deps'
import { defaultExt, MediaPicker, NUMBER_MODES, PresetPicker, PROTECTION_OPTIONS, templateExample, type SettingsTab } from './SettingsDialog'
import { Icon, Segmented, Toggle, ui } from './ui'

/** Última pasta do caminho ("C:\Users\x\Music\yt-dlp" → "yt-dlp"). */
const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p

/** Coluna da esquerda: só o que se mexe toda hora. O resto fica no modal de Configurações. */
export function Sidebar({ openSettings }: { openSettings(tab?: SettingsTab): void }) {
  const settings = useSettings((s) => s.settings)
  const save = useSettings((s) => s.save)
  const deps = useDeps((s) => s.statuses)
  const depsLoading = useDeps((s) => s.loading)
  if (!settings) return null

  const missing = deps.filter((d) => !d.installed)
  const stuck = deps.filter((d) => d.unresponsive)
  const mode = NUMBER_MODES.find((m) => m.value === settings.numberMode) ?? NUMBER_MODES[0]
  const ext = defaultExt(settings)
  const pickFolder = async (): Promise<void> => {
    const dir = await window.api.dialog.pickFolder(settings.outputDir)
    if (dir) await save({ outputDir: dir })
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-auto p-4">
        <section className="space-y-2">
          <h3 className={ui.label}>Preset</h3>
          <PresetPicker settings={settings} save={save} compact />
        </section>

        <section className="space-y-2">
          <h3 className={ui.label}>Salvar em</h3>
          <div className="flex items-center gap-2.5 rounded-md border border-white/10 bg-white/3 px-2.5 py-2">
            <Icon name="folder" className="text-white/50" />
            <div className="min-w-0 flex-1" title={settings.outputDir}>
              <div className="truncate text-xs font-semibold">{baseName(settings.outputDir)}</div>
              <div className="truncate font-mono text-[10px] text-white/40">{settings.outputDir}</div>
            </div>
            <button className="shrink-0 text-xs font-medium text-blue-400 hover:text-blue-300" onClick={() => void pickFolder()}>
              alterar
            </button>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className={ui.label}>Formato padrão</h3>
          <MediaPicker settings={settings} save={save} />
          <p className={ui.help}>Cada faixa pode ter um formato próprio na tabela.</p>
        </section>

        <section className="space-y-2">
          <h3 className={ui.label}>Proteção contra bloqueio</h3>
          <Segmented value={settings.antiBlock} options={PROTECTION_OPTIONS} onChange={(v) => void save({ antiBlock: v })} />
          <p className={ui.help}>{PROFILES[settings.antiBlock]?.description}</p>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className={ui.label}>Numerar arquivos</h3>
            <Toggle label="Numerar arquivos na ordem escolhida" checked={settings.numberFiles} onChange={(v) => void save({ numberFiles: v })} />
          </div>
          {settings.numberFiles ? (
            <>
              <select className={`${ui.field} w-full`} value={settings.numberMode} onChange={(e) => void save({ numberMode: e.target.value as NumberMode })}>
                {NUMBER_MODES.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
              <p className={ui.help}>
                Ex.: <span className="font-mono text-white/70">{templateExample(settings.outputTemplate, ext, numberPrefix(1, 1))}</span>. {mode.help}
              </p>
            </>
          ) : (
            <p className={ui.help}>
              Desligado: <span className="font-mono text-white/70">{templateExample(settings.outputTemplate, ext, null)}</span>
            </p>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className={ui.label}>Adicionar links copiados</h3>
            <Toggle label="Adicionar links copiados à lista automaticamente" checked={settings.clipboardAutoLoad} onChange={(v) => void save({ clipboardAutoLoad: v })} />
          </div>
          <p className={ui.help}>
            {settings.clipboardAutoLoad
              ? 'Links copiados entram na lista sem perguntar.'
              : settings.clipboardWatch
                ? 'Desligado: o app pergunta a cada link copiado.'
                : 'Desligado: links copiados são ignorados.'}
          </p>
        </section>

        <button
          className="flex w-full items-center justify-between rounded-md border border-white/10 bg-white/4 px-2.5 py-2 text-xs text-white/80 hover:bg-white/8 hover:text-white"
          onClick={() => openSettings()}
        >
          Todas as configurações
          <Icon name="chevronRight" className="text-white/40" />
        </button>
      </div>

      {/* status das dependências */}
      <div className="flex items-center gap-2 border-t border-white/10 px-4 py-2.5 text-[11px]">
        <span className={`size-1.5 shrink-0 rounded-full ${depsLoading ? 'bg-white/30' : missing.length ? 'bg-rose-500' : stuck.length ? 'bg-amber-400' : 'bg-emerald-500'}`} />
        <span className={`min-w-0 flex-1 ${missing.length ? 'text-rose-300' : stuck.length ? 'text-amber-300' : 'text-white/55'}`}>
          {depsLoading
            ? 'verificando dependências…'
            : missing.length
              ? `faltando: ${missing.map((d) => d.name).join(', ')}`
              : stuck.length
                ? `sem resposta: ${stuck.map((d) => d.name).join(', ')}`
                : `${deps.map((d) => d.name).join(' · ')} prontos`}
        </span>
        <button className="shrink-0 text-blue-400 underline-offset-2 hover:underline" onClick={() => openSettings('deps')}>
          {missing.length ? 'instalar' : stuck.length ? 'ver' : 'gerenciar'}
        </button>
      </div>
    </div>
  )
}
