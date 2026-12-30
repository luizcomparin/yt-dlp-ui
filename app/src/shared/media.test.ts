import { describe, expect, it } from 'vitest'
import type { AudioFormat, Track, VideoFormat } from './ipc'
import {
  choiceKind, labelOfFormat, hasFormat, toEnqueue, genericVideoSelector, parseRule, pickVideo, planDownload, ruleChoice, sortVideoFormats, videoQualityLabel, type MediaDefaults
} from './media'

const audio = (formatId: string, ext: string, acodec: string, abr: number): AudioFormat => ({
  formatId, ext, acodec, abr, asr: 48000, filesize: abr * 1000, filesizeIsEstimate: false, note: null, language: null, drc: false, original: true
})
const video = (formatId: string, vcodec: string, quality: number, extra: Partial<VideoFormat> = {}): VideoFormat => ({
  formatId, ext: vcodec.startsWith('vp') ? 'webm' : 'mp4', vcodec, width: null, height: quality, quality, fps: 30, tbr: quality,
  filesize: quality * 10_000, filesizeIsEstimate: false, dynamicRange: 'SDR', ...extra
})

const A251 = audio('251', 'webm', 'opus', 137)
const A140 = audio('140', 'm4a', 'mp4a.40.2', 129)
// resoluções e codecs do vídeo real RsQTY9VLGPs (vai até 1440p, sem H.264 acima de 1080p)
const V = {
  h1080: video('137', 'avc1.640028', 1080),
  vp1080: video('248', 'vp9', 1080),
  av1080: video('399', 'av01.0.08M.08', 1080),
  vp1440: video('271', 'vp9', 1440),
  av1440: video('400', 'av01.0.12M.08', 1440),
  h720: video('136', 'avc1.4D401F', 720),
  vp720: video('247', 'vp9', 720)
}
const VIDEOS = Object.values(V)

const track = (over: Partial<Track> = {}): Track => ({
  rowId: 'x', videoId: 'x', url: '', index: 1, title: 'Faixa', channel: null, duration: 100, thumbnail: '', uploadDate: null,
  availability: 'available', availabilityReason: null, sizeBytes: 137_000, sizeIsEstimate: false,
  bestFormat: A251, formats: [A140, A251], videoFormats: VIDEOS, enrichedAt: 1, replacedFrom: null, ...over
})

const AUDIO: MediaDefaults = { mediaType: 'audio', audioFormat: 'best', videoQuality: '1080', videoContainer: 'mp4' }
const VIDEO: MediaDefaults = { ...AUDIO, mediaType: 'video' }

describe('pickVideo', () => {
  it('mp4: maior qualidade até o teto, H.264 antes de VP9/AV1', () => {
    expect(pickVideo(VIDEOS, '1080', 'mp4')?.formatId).toBe('137')
    expect(pickVideo(VIDEOS, '720', 'mp4')?.formatId).toBe('136')
  })
  it('mkv: AV1 antes de VP9 e H.264', () => {
    expect(pickVideo(VIDEOS, '1080', 'mkv')?.formatId).toBe('399')
  })
  it('sem H.264 na qualidade, mp4 aceita VP9', () => {
    expect(pickVideo(VIDEOS, 'best', 'mp4')?.formatId).toBe('271')
  })
  it('qualidade indisponível: a melhor abaixo do teto', () => {
    expect(pickVideo(VIDEOS, '2160', 'mp4')?.formatId).toBe('271')
  })
  it('nada abaixo do teto: fica com a menor', () => {
    expect(pickVideo([V.h1080, V.h720], '360', 'mp4')?.formatId).toBe('136')
  })
  it('fps maior primeiro; SDR antes de HDR', () => {
    const f60 = video('299', 'avc1', 1080, { fps: 60 })
    const hdr = video('699', 'av01', 1080, { fps: 60, dynamicRange: 'HDR10' })
    expect(pickVideo([V.h1080, hdr, f60], '1080', 'mkv')?.formatId).toBe('299')
  })
})

describe('planDownload', () => {
  it('áudio: igual ao comportamento anterior', () => {
    const p = planDownload(track(), { ...AUDIO, audioFormat: 'opus' })
    expect(p).toMatchObject({ kind: 'audio', format: 'bestaudio[acodec=opus]/bestaudio', container: null, label: 'opus 137k', size: 137_000 })
  })
  it('vídeo: format_id exato + áudio m4a, com o seletor genérico de reserva; tamanho = vídeo + áudio', () => {
    const p = planDownload(track(), VIDEO)
    expect(p.kind).toBe('video')
    expect(p.container).toBe('mp4')
    expect(p.format).toBe(`137+ba[ext=m4a]/137+ba/${genericVideoSelector('1080', 'mp4')}`)
    expect(p.label).toBe('1080p · h264')
    expect(p.size).toBe(1080 * 10_000 + 129_000)
    expect(p.missingQuality).toBeNull()
  })
  it('vídeo sem a qualidade pedida: avisa o que falta', () => {
    const p = planDownload(track({ videoFormats: [V.h720, V.vp720] }), VIDEO)
    expect(p.label).toBe('720p · h264')
    expect(p.missingQuality).toBe('1080')
  })
  it('cache antigo sem formatos de vídeo: seletor genérico e aviso de dados faltando', () => {
    const p = planDownload(track({ videoFormats: null }), VIDEO)
    expect(p).toMatchObject({ kind: 'video', format: genericVideoSelector('1080', 'mp4'), size: null, needsVideoInfo: true, label: 'até 1080p' })
  })
  it('escolha exata na linha vale sobre o padrão (vídeo e áudio)', () => {
    expect(planDownload(track(), AUDIO, '271')).toMatchObject({ kind: 'video', label: '1440p · vp9', missingQuality: null })
    expect(planDownload(track(), VIDEO, '140')).toMatchObject({ kind: 'audio', format: '140', label: 'aac 129k' })
  })
  it('regra aplicada à seleção vale sobre o padrão', () => {
    expect(planDownload(track(), AUDIO, ruleChoice({ kind: 'video', quality: '720' }))).toMatchObject({ kind: 'video', label: '720p · h264' })
    expect(planDownload(track(), VIDEO, ruleChoice({ kind: 'audio', pref: 'm4a' }))).toMatchObject({ kind: 'audio', label: 'aac 129k' })
  })
  it('format_id que não existe neste vídeo cai no padrão', () => {
    expect(planDownload(track(), AUDIO, '999').kind).toBe('audio')
  })
  it('sem faixa (ex.: substituição): só pela regra', () => {
    expect(planDownload(null, VIDEO).format).toBe(genericVideoSelector('1080', 'mp4'))
    expect(planDownload(null, AUDIO).format).toBe('bestaudio')
  })
})

describe('escolhas e rótulos', () => {
  it('regras: ida e volta; valores inválidos viram null', () => {
    expect(parseRule(ruleChoice({ kind: 'video', quality: '1440' }))).toEqual({ kind: 'video', quality: '1440' })
    expect(parseRule(ruleChoice({ kind: 'audio', pref: 'opus' }))).toEqual({ kind: 'audio', pref: 'opus' })
    expect(parseRule('rule:video:999')).toBeNull()
    expect(parseRule('251')).toBeNull()
  })
  it('choiceKind', () => {
    expect(choiceKind(track(), AUDIO)).toBe('audio')
    expect(choiceKind(track(), AUDIO, '137')).toBe('video')
    expect(choiceKind(track(), VIDEO, '251')).toBe('audio')
    expect(choiceKind(track(), AUDIO, 'rule:video:best')).toBe('video')
  })
  it('seletor genérico: teto de altura, m4a preferido no mp4, sempre com reserva', () => {
    expect(genericVideoSelector('720', 'mp4')).toBe('bv*[height<=720]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/bv*+ba[ext=m4a]/bv*+ba/b')
    expect(genericVideoSelector('best', 'mkv')).toBe('bv*+ba/b')
  })
  it('rótulo de qualidade', () => {
    expect(videoQualityLabel(video('1', 'vp9', 2160, { fps: 60, dynamicRange: 'HDR10' }))).toBe('2160p60 HDR')
    expect(videoQualityLabel(V.h720)).toBe('720p')
  })
  it('ordem do select: qualidade, depois codec do contêiner', () => {
    expect(sortVideoFormats(VIDEOS, 'mp4').map((f) => f.formatId)).toEqual(['271', '400', '137', '248', '399', '136', '247'])
  })
})

describe('Instagram', () => {
  const v1080 = video('dash-1v', 'vp09.00.40.08', 1080, { width: 1080, height: 1920 })
  const ig = track({ videoId: 'ig:DhYKiFOIybs', videoFormats: [v1080] })

  it('baixa vídeo mesmo com o app em áudio; a escolha da linha prevalece', () => {
    expect(planDownload(ig, AUDIO)).toMatchObject({ kind: 'video', label: '1080p · vp9', missingQuality: null })
    expect(choiceKind(ig, AUDIO)).toBe('video')
    expect(choiceKind(track({ videoId: 'fb:170797' }), AUDIO)).toBe('video')
    expect(planDownload(ig, AUDIO, 'rule:audio:best').kind).toBe('audio')
    expect(planDownload(ig, AUDIO, '140').kind).toBe('audio')
  })
  it('vídeo vertical: o seletor de reserva limita pela largura', () => {
    const { format } = planDownload(ig, AUDIO)
    expect(format).toContain('[width<=1080]')
    expect(format).not.toContain('height')
  })
  it('sem áudio conhecido (vídeo mudo): aceita só o vídeo', () => {
    expect(planDownload(track({ ...ig, formats: [], bestFormat: null }), AUDIO).format).toContain('dash-1v+ba/dash-1v/bv*')
  })
})

describe('já baixado neste formato?', () => {
  const D: MediaDefaults = { mediaType: 'video', audioFormat: 'best', videoQuality: '1080', videoContainer: 'mp4' }
  const want = toEnqueue(planDownload(track(), D))
  const have = (over: object) => [{ media: 'video' as const, formatId: '137', label: null, container: 'mp4' as const, ...over }]

  it('mesmo formato sim; outra qualidade ou outro contêiner não', () => {
    expect(want).toMatchObject({ formatId: '137', label: '1080p · h264' })
    expect(hasFormat(want, have({}))).toBe(true)
    expect(hasFormat(want, have({ formatId: '136' }))).toBe(false)
    expect(hasFormat(want, have({ container: 'mkv' }))).toBe(false)
    expect(hasFormat(want, [...have({ formatId: '136' }), ...have({})])).toBe(true)
  })
  it('no vídeo, o mesmo rótulo vale mesmo com outro format_id', () => {
    expect(hasFormat(want, have({ formatId: '999', label: '1080p · h264' }))).toBe(true)
  })
  it('na dúvida, conta como baixado', () => {
    expect(hasFormat(want, undefined)).toBe(true)
    expect(hasFormat(want, have({ formatId: null }))).toBe(true)
    expect(hasFormat(toEnqueue(planDownload(null, D)), have({ formatId: '136' }))).toBe(true)
  })
  it('áudio: opus e m4a são formatos diferentes', () => {
    const opus = toEnqueue(planDownload(track(), { ...D, mediaType: 'audio' }))
    expect(opus.formatId).toBe('251')
    expect(hasFormat(opus, [{ media: 'audio', formatId: '140', label: 'aac 129k', container: null }])).toBe(false)
  })
  it('rótulo de um format_id da faixa', () => {
    expect(labelOfFormat(track(), '136')).toBe('720p · h264')
    expect(labelOfFormat(track(), '251')).toBe('opus 137k')
    expect(labelOfFormat(track(), 'x')).toBeNull()
  })
})
