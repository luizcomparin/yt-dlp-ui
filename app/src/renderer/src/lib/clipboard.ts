// Cópia para a área de transferência feita pelo próprio app.
// O monitor do clipboard (R11) oferece carregar qualquer link do YouTube copiado; um link copiado
// pelo app (ex.: "copiar link" de uma faixa) não deve disparar esse aviso.

let selfCopied: string | null = null

/** Copia o texto e lembra que foi o app que copiou. */
export async function copyText(text: string): Promise<void> {
  selfCopied = text.trim()
  await navigator.clipboard.writeText(text)
}

/** O link avisado pelo monitor foi copiado pelo próprio app (ignorar o aviso). */
export const copiedByApp = (url: string): boolean => selfCopied === url.trim()
