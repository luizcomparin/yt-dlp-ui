import { useMemo } from 'react'
import { create } from 'zustand'
import type { Settings } from '@shared/ipc'
import type { MediaDefaults } from '@shared/media'

interface SettingsState {
  settings: Settings | null
  load(): Promise<void>
  save(patch: Partial<Settings>): Promise<void>
}

/** Configurações compartilhadas entre componentes (fonte da verdade: settings.json no main). */
export const useSettings = create<SettingsState>((set) => ({
  settings: null,
  load: async () => set({ settings: await window.api.settings.get() }),
  save: async (patch) => set({ settings: await window.api.settings.update(patch) })
}))

export function bindSettingsEvents(): () => void {
  return window.api.settings.onChanged((settings) => useSettings.setState({ settings }))
}

const FALLBACK: MediaDefaults = { mediaType: 'audio', audioFormat: 'best', videoQuality: '1080', videoContainer: 'mp4' }

/** Padrões de formato (tipo, áudio, qualidade e contêiner do vídeo) das configurações, sem hook. */
export function mediaDefaultsOf(s: Settings | null): MediaDefaults {
  if (!s) return FALLBACK
  return { mediaType: s.mediaType, audioFormat: s.audioFormat, videoQuality: s.videoQuality, videoContainer: s.videoContainer }
}

/** Padrões de formato das configurações (objeto estável enquanto os quatro valores não mudam). */
export function useMediaDefaults(): MediaDefaults {
  const mediaType = useSettings((s) => s.settings?.mediaType ?? FALLBACK.mediaType)
  const audioFormat = useSettings((s) => s.settings?.audioFormat ?? FALLBACK.audioFormat)
  const videoQuality = useSettings((s) => s.settings?.videoQuality ?? FALLBACK.videoQuality)
  const videoContainer = useSettings((s) => s.settings?.videoContainer ?? FALLBACK.videoContainer)
  return useMemo(() => ({ mediaType, audioFormat, videoQuality, videoContainer }), [mediaType, audioFormat, videoQuality, videoContainer])
}
