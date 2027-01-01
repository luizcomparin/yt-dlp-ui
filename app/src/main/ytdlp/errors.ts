import type { Availability } from '@shared/ipc'
import { SITE_NAME, type Site } from '@shared/sites'

export type ErrorKind =
  | 'private'
  | 'deleted'
  | 'age'
  | 'members'
  | 'premium'
  | 'login'
  | 'geo'
  | 'live'
  | 'unavailable'
  | 'rate-limit'
  | 'forbidden'
  | 'network'
  | 'file'
  | 'unknown'

export interface ClassifiedError {
  kind: ErrorKind
  /** Disponibilidade a gravar na faixa; `null` = não alterar (erro transitório). */
  availability: Availability | null
  /** Erros transitórios devem ser tentados de novo mais tarde. */
  transient: boolean
  /** Motivo curto em português para a UI. */
  reason: string
  /** Mensagem original do yt-dlp. */
  message: string
}

// Ordem importa: regras mais específicas primeiro.
const RULES: Array<{ re: RegExp; kind: ErrorKind; availability: Availability | null; transient: boolean; reason: string }> = [
  // mensagem do próprio app (fila): baixou em outro formato, mas o arquivo antigo não pôde ser trocado
  { re: /^Arquivo não substituído/, kind: 'file', availability: null, transient: false, reason: 'arquivo antigo não substituído' },
  // Instagram: post privado, restrito ou acesso anônimo limitado. Antes do rate-limit porque o texto
  // cita "rate-limit reached or login required", e insistir sem cookies não resolve.
  { re: /empty media response|rate-limit reached or login required|only available for registered users/i, kind: 'login', availability: 'restricted', transient: false, reason: 'requer login (configure cookies em Configurações › Rede e proteção)' },
  // Facebook: a mesma mensagem para vídeo privado, inexistente ou que exige login
  { re: /no video found/i, kind: 'login', availability: 'restricted', transient: false, reason: 'vídeo não encontrado ou requer login (configure cookies em Configurações › Rede e proteção)' },
  // X: a mesma mensagem para tweet sem vídeo, removido ou sensível (que o X não entrega sem login)
  { re: /no video could be found in this tweet/i, kind: 'login', availability: 'restricted', transient: false, reason: 'tweet sem vídeo, removido ou com conteúdo sensível (para este, configure cookies de uma conta do X em Configurações › Rede e proteção)' },
  { re: /nsfw tweet requires authentication/i, kind: 'login', availability: 'restricted', transient: false, reason: 'conteúdo sensível: configure cookies de uma conta do X com a data de nascimento informada (Configurações › Rede e proteção)' },
  { re: /not authorized to view this protected tweet/i, kind: 'login', availability: 'restricted', transient: false, reason: 'conta protegida: configure cookies de uma conta do X que a siga (Configurações › Rede e proteção)' },
  // X: o tweet não tem vídeo próprio, só um link (ver extractPost)
  { re: /no suitable extractor/i, kind: 'unavailable', availability: 'unavailable', transient: false, reason: 'o tweet só leva a uma transmissão ou a outra página, sem vídeo próprio' },
  { re: /there is no video in this post|no video formats found/i, kind: 'unavailable', availability: 'unavailable', transient: false, reason: 'não há vídeo nesse link' },
  // 403 no download: o site recusou/expirou o link do arquivo de áudio. Temporário — costuma resolver tentando de novo.
  { re: /HTTP Error 403|403: Forbidden/i, kind: 'forbidden', availability: null, transient: true, reason: 'acesso negado pelo site (403), temporário' },
  { re: /not a bot|HTTP Error 429|Too Many Requests|rate.?limit/i, kind: 'rate-limit', availability: null, transient: true, reason: 'bloqueio temporário do site (rate limit)' },
  { re: /private video/i, kind: 'private', availability: 'private', transient: false, reason: 'vídeo privado' },
  // Content ID: bloqueio por reivindicação (pode ser regional) → indisponível, não removido
  { re: /blocked due to the claimed content/i, kind: 'unavailable', availability: 'unavailable', transient: false, reason: 'bloqueado por reivindicação de direitos (gravadora)' },
  { re: /copyright/i, kind: 'deleted', availability: 'deleted', transient: false, reason: 'removido por direitos autorais' },
  { re: /account associated with this video has been terminated/i, kind: 'deleted', availability: 'deleted', transient: false, reason: 'conta do canal encerrada' },
  { re: /removed by the uploader|has been removed|was removed|deleted video/i, kind: 'deleted', availability: 'deleted', transient: false, reason: 'vídeo removido' },
  { re: /confirm your age|age.?restricted|inappropriate for some users/i, kind: 'age', availability: 'restricted', transient: false, reason: 'restrição de idade (requer cookies)' },
  { re: /members.?only|join this channel|available to this channel's members/i, kind: 'members', availability: 'restricted', transient: false, reason: 'exclusivo para membros' },
  { re: /premium/i, kind: 'premium', availability: 'restricted', transient: false, reason: 'exclusivo YouTube Premium' },
  { re: /not made this video available in your country|blocked it in your country|not available in your country|geo.?restrict/i, kind: 'geo', availability: 'unavailable', transient: false, reason: 'bloqueado na sua região' },
  { re: /live event will begin|premieres in|is_upcoming|this live event/i, kind: 'live', availability: 'unavailable', transient: false, reason: 'transmissão/estreia ainda não começou' },
  { re: /timed out|connection (reset|refused|aborted)|getaddrinfo|network is unreachable|temporary failure|HTTP Error 5\d\d|Unable to download (webpage|API page)/i, kind: 'network', availability: null, transient: true, reason: 'erro de rede' },
  { re: /video (is )?unavailable|no longer available|not available/i, kind: 'unavailable', availability: 'unavailable', transient: false, reason: 'vídeo indisponível' }
]

export function classifyError(message: string): ClassifiedError {
  for (const r of RULES) {
    if (r.re.test(message)) {
      return { kind: r.kind, availability: r.availability, transient: r.transient, reason: r.reason, message }
    }
  }
  return { kind: 'unknown', availability: 'unavailable', transient: false, reason: 'erro desconhecido', message }
}

/** Texto para a UI quando o site bloqueia temporariamente (429 / "not a bot"). */
export const rateLimitMessage = (site: Site): string =>
  `O ${SITE_NAME[site]} bloqueou temporariamente as requisições deste computador. Espere algumas horas (ou troque de rede) e clique em Carregar de novo. Usar cookies do navegador (Configurações) reduz esse bloqueio.`

export const RATE_LIMIT_MESSAGE = rateLimitMessage('youtube')

export const isRateLimit = (raw: string | null): boolean => !!raw && classifyError(splitVideoError(raw).message).kind === 'rate-limit'

/** Mensagem curta para a falha ao carregar um link; o texto bruto do yt-dlp vai à parte, nos detalhes técnicos. */
export function loadErrorMessage(raw: string | null, site: Site = 'youtube'): string {
  if (!raw) return 'Nenhum vídeo encontrado nesse link.'
  const c = classifyError(splitVideoError(raw).message)
  return c.kind === 'rate-limit' ? rateLimitMessage(site) : `Não foi possível carregar: ${c.reason}.`
}

/**
 * Extrai o ID do vídeo de uma mensagem de erro do yt-dlp.
 * Os do YouTube têm 11 caracteres; nos outros sites o tamanho varia.
 * Ex.: "[youtube] aaaaaaaaaaa: This video is unavailable" → { id, message }
 */
export function splitVideoError(message: string): { id: string | null; message: string } {
  const m = message.match(/^\[(?:[\w:]+\]\s+(?=[\w-]{11}:)|(?:Instagram|facebook|twitter)\]\s+)([\w-]+):\s*(.*)$/s)
  return m ? { id: m[1], message: m[2] } : { id: null, message }
}
