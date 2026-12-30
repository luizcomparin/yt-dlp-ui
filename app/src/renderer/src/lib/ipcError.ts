/** Mensagem de um erro vindo do processo principal, sem o prefixo do Electron. */
export const cleanError = (e: unknown): string => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
