import { describe, expect, it } from 'vitest'
import { classifyError, loadErrorMessage, RATE_LIMIT_MESSAGE, splitVideoError } from './errors'

describe('splitVideoError', () => {
  it('extrai o id (formato real do yt-dlp)', () => {
    expect(splitVideoError('[youtube] aaaaaaaaaaa: This video is unavailable')).toEqual({
      id: 'aaaaaaaaaaa',
      message: 'This video is unavailable'
    })
  })
  it('Instagram: código de qualquer tamanho', () => {
    expect(splitVideoError('[Instagram] AbC_1: Sem acesso').id).toBe('AbC_1')
    expect(splitVideoError('[Instagram] DhYKiFOIybs: Sem acesso')).toEqual({ id: 'DhYKiFOIybs', message: 'Sem acesso' })
    expect(splitVideoError('[facebook] 1707975830982979: Sem acesso').id).toBe('1707975830982979')
    expect(splitVideoError('[twitter] 1575199173472927762: Sem acesso').id).toBe('1575199173472927762')
  })
  it('sem id → id null', () => {
    expect(splitVideoError('Unable to download webpage')).toEqual({ id: null, message: 'Unable to download webpage' })
  })
})

describe('classifyError', () => {
  // mensagens reais (yt-dlp 2026.10.26) da playlist de uso do projeto
  const cases: Array<[string, string, string | null, boolean]> = [
    ['Private video. If the owner of this video has granted you access, please sign in. Use --cookies-from-browser or --cookies for the authentication.', 'private', 'private', false],
    ['Video unavailable. It was removed following a copyright removal request by DEAMN', 'deleted', 'deleted', false],
    ["Private video. Sign in if you've been granted access to this video", 'private', 'private', false],
    ['Video unavailable. This video has been removed by the uploader', 'deleted', 'deleted', false],
    ['This video is no longer available because the YouTube account associated with this video has been terminated.', 'deleted', 'deleted', false],
    ['Sign in to confirm your age. This video may be inappropriate for some users.', 'age', 'restricted', false],
    ['Join this channel to get access to members-only content like this video, and other exclusive perks.', 'members', 'restricted', false],
    ['The uploader has not made this video available in your country', 'geo', 'unavailable', false],
    ['This video is unavailable', 'unavailable', 'unavailable', false],
    ["Sign in to confirm you're not a bot. Use --cookies-from-browser or --cookies for the authentication.", 'rate-limit', null, true],
    ['Unable to download API page: HTTP Error 429: Too Many Requests', 'rate-limit', null, true],
    ['Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>', 'network', null, true],
    // erro real dos downloads do usuário (6 faixas): temporário, deve ser re-tentado
    ['unable to download video data: HTTP Error 403: Forbidden', 'forbidden', null, true],
    // Instagram (reais): post inacessível sem login; o texto cita rate-limit, mas não é bloqueio temporário
    ['Instagram sent an empty media response. Check if this post is accessible in your browser without being logged-in.', 'login', 'restricted', false],
    ['Requested content is not available, rate-limit reached or login required. Use --cookies', 'login', 'restricted', false],
    ['There is no video in this post', 'unavailable', 'unavailable', false],
    // Facebook (real): reel inexistente
    ['No video found. Check if this post is accessible in your browser without being logged-in. If it is not, then use --cookies-from-browser', 'login', 'restricted', false],
    // X: a 1ª é real (sensível sem login, removido e só com foto dão a mesma); as outras vêm do código do yt-dlp
    ['No video could be found in this tweet', 'login', 'restricted', false],
    ['NSFW tweet requires authentication. Use --cookies-from-browser or --cookies for the authentication.', 'login', 'restricted', false],
    ['You are not authorized to view this protected tweet. Use --cookies', 'login', 'restricted', false],
    ['No suitable extractor found for URL https://exemplo.com', 'unavailable', 'unavailable', false],
    ['algo inesperado', 'unknown', 'unavailable', false]
  ]
  it.each(cases)('%s', (msg, kind, availability, transient) => {
    const r = classifyError(msg)
    expect(r.kind).toBe(kind)
    expect(r.availability).toBe(availability)
    expect(r.transient).toBe(transient)
  })

  it('motivos específicos para direitos autorais e conta encerrada', () => {
    expect(classifyError('Video unavailable. It was removed following a copyright removal request by X').reason).toBe('removido por direitos autorais')
    expect(classifyError('This video is no longer available because the YouTube account associated with this video has been terminated.').reason).toBe('conta do canal encerrada')
    expect(classifyError('Video unavailable. It was blocked due to the claimed content by SME.')).toMatchObject({
      availability: 'unavailable',
      reason: 'bloqueado por reivindicação de direitos (gravadora)'
    })
  })
})

describe('loadErrorMessage', () => {
  it('bloqueio (mensagem real com id) → texto amigável, sem o texto bruto', () => {
    const raw = "[youtube] RsQTY9VLGPs: Sign in to confirm you're not a bot. Use --cookies-from-browser or --cookies for the authentication."
    expect(loadErrorMessage(raw)).toBe(RATE_LIMIT_MESSAGE)
  })
  it('outros erros → motivo curto', () => {
    expect(loadErrorMessage('[youtube] aaaaaaaaaaa: This video is unavailable')).toBe('Não foi possível carregar: vídeo indisponível.')
  })
  it('bloqueio cita o site do link', () => {
    expect(loadErrorMessage('[Instagram] DhYKiFOIybs: HTTP Error 429: Too Many Requests', 'instagram')).toMatch(/^O Instagram bloqueou/)
  })
  it('sem erro do yt-dlp → nenhum vídeo', () => {
    expect(loadErrorMessage(null)).toBe('Nenhum vídeo encontrado nesse link.')
  })
})
