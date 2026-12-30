import type { MediaKind } from '@shared/ipc'
import { AUDIO_PREF_LABEL, ruleChoice, VIDEO_QUALITIES } from '@shared/media'

/** Opções de regra de formato ("áudio opus", "vídeo até 1080p") para um <select>. `hide`: tipo que não deve ser oferecido. */
export function FormatRuleOptions({ hide }: { hide?: MediaKind | null }) {
  return (
    <>
      {hide !== 'audio' && (
        <optgroup label="Áudio">
          {(['best', 'opus', 'm4a'] as const).map((pref) => (
            <option key={pref} value={ruleChoice({ kind: 'audio', pref })}>{AUDIO_PREF_LABEL[pref]}</option>
          ))}
        </optgroup>
      )}
      {hide !== 'video' && (
        <optgroup label="Vídeo">
          {VIDEO_QUALITIES.map((q) => (
            <option key={q.value} value={ruleChoice({ kind: 'video', quality: q.value })}>
              {q.value === 'best' ? 'melhor qualidade' : `até ${q.label}`}
            </option>
          ))}
        </optgroup>
      )}
    </>
  )
}
