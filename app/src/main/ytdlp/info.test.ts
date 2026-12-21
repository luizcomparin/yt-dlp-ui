import { describe, expect, it } from 'vitest'
import { parseEnrichInfo, parseFlatEntry, parseYoutubeUrl } from './info'

describe('parseFlatEntry', () => {
  it('lê entrada de playlist (formato real)', () => {
    const e = parseFlatEntry({
      id: 'fcnDmrtj6Sk', title: 'Shakira, Burna Boy - Dai Dai (Official Video)', duration: 241, channel: 'Shakira',
      playlist_id: 'PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i', playlist_title: 'Top 100 Songs Global', playlist_count: 99,
      playlist_index: 1, playlist_channel: 'YouTube Music Global Charts'
    })
    expect(e).toMatchObject({
      id: 'fcnDmrtj6Sk', duration: 241, channel: 'Shakira', availability: null, index: 1,
      playlist: { id: 'PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i', title: 'Top 100 Songs Global', count: 99, channel: 'YouTube Music Global Charts' }
    })
  })

  it('vídeo único: sem playlist', () => {
    expect(parseFlatEntry({ id: 'jNQXAC9IVRw', title: 'Me at the zoo', duration: 19, channel: 'jawed' })?.playlist).toBeNull()
  })

  it('detecta privado e removido pelo título', () => {
    expect(parseFlatEntry({ id: 'aaaaaaaaaaa', title: '[Private video]' })?.availability).toBe('private')
    expect(parseFlatEntry({ id: 'bbbbbbbbbbb', title: '[Deleted video]' })?.availability).toBe('deleted')
  })

  it('detecta restrito pelo campo availability', () => {
    expect(parseFlatEntry({ id: 'ccccccccccc', title: 'x', availability: 'subscriber_only' })).toMatchObject({
      availability: 'restricted', availabilityReason: 'exclusivo para membros'
    })
  })

  it('sem id → null', () => {
    expect(parseFlatEntry({ title: 'x' })).toBeNull()
  })
})

describe('parseEnrichInfo', () => {
  // recorte da saída real do yt-dlp 2026.10.26
  const real = {
    id: 'fcnDmrtj6Sk', upload_date: '20260523', timestamp: 1779552843, availability: 'public', duration: 240,
    format_id: '251', ext: 'webm', acodec: 'opus', abr: 137.143, asr: 48000, filesize: 4116723, filesize_approx: 4116707,
    live_status: 'not_live', age_limit: 0,
    formats: [
      { format_id: '233', ext: 'mp4', vcodec: 'none', format_note: 'Default, low' },
      { format_id: '140', ext: 'm4a', acodec: 'mp4a.40.2', vcodec: 'none', abr: 129.5, filesize: 3887650, format_note: 'medium' },
      { format_id: '251-drc', ext: 'webm', acodec: 'opus', vcodec: 'none', abr: 107.4, filesize_approx: 255427, format_note: 'medium, DRC' },
      { format_id: '251', ext: 'webm', acodec: 'opus', vcodec: 'none', abr: 137.143, filesize: 4116723, format_note: 'medium' },
      { format_id: '137', ext: 'mp4', acodec: 'none', vcodec: 'avc1.640028', tbr: 4000 }
    ]
  }

  it('usa o formato bestaudio do topo e tamanho exato', () => {
    const r = parseEnrichInfo(real)!
    expect(r).toMatchObject({ id: 'fcnDmrtj6Sk', uploadDate: '20260523', availability: 'available', sizeBytes: 4116723, sizeIsEstimate: false })
    expect(r.bestFormat).toMatchObject({ formatId: '251', ext: 'webm', acodec: 'opus', abr: 137.143 })
  })

  it('lista só formatos de áudio com codec conhecido e marca DRC', () => {
    const r = parseEnrichInfo(real)!
    expect(r.formats.map((f) => f.formatId)).toEqual(['140', '251-drc', '251'])
    expect(r.formats.find((f) => f.formatId === '251-drc')?.drc).toBe(true)
  })

  it('marca faixas originais em vídeo com dublagem automática', () => {
    const r = parseEnrichInfo({
      id: 'RsQTY9VLGPs', duration: 787, format_id: '251-20', ext: 'webm', acodec: 'opus', abr: 137.045,
      language: 'en-US', format_note: 'English (US) original (default), medium',
      formats: [
        { format_id: '139-0', ext: 'm4a', acodec: 'mp4a.40.5', vcodec: 'none', abr: 48.79, language: 'ar', format_note: 'Arabic, low' },
        { format_id: '251-19', ext: 'webm', acodec: 'opus', vcodec: 'none', abr: 152.7, language: 'ta', format_note: 'Tamil, medium' },
        { format_id: '251-drc', ext: 'webm', acodec: 'opus', vcodec: 'none', abr: 137.1, language: 'en-US', format_note: 'English (US) original (default), medium, DRC' },
        { format_id: '251-20', ext: 'webm', acodec: 'opus', vcodec: 'none', abr: 137.045, language: 'en-US', format_note: 'English (US) original (default), medium' }
      ]
    })!
    expect(r.bestFormat?.original).toBe(true)
    expect(r.formats.filter((f) => f.original).map((f) => f.formatId)).toEqual(['251-drc', '251-20'])
  })

  it('vídeo comum: todos os formatos são originais', () => {
    expect(parseEnrichInfo(real)!.formats.every((f) => f.original)).toBe(true)
  })

  it('lê formatos de vídeo: só https e sem áudio embutido; qualidade pelo format_note', () => {
    // recorte real (RsQTY9VLGPs, yt-dlp 2026.12): HLS duplica as resoluções; o 18 traz áudio de dublagem
    const r = parseEnrichInfo({
      id: 'v', duration: 100, format_id: '251', ext: 'webm', acodec: 'opus', abr: 137,
      formats: [
        { format_id: 'sb0', ext: 'mhtml', vcodec: 'none', acodec: 'none', protocol: 'mhtml' },
        { format_id: '270', ext: 'mp4', vcodec: 'avc1.640028', acodec: 'none', protocol: 'm3u8_native', width: 1920, height: 1080, tbr: 4684 },
        { format_id: '137', ext: 'mp4', vcodec: 'avc1.640028', acodec: 'none', protocol: 'https', width: 1920, height: 1080, fps: 30, vbr: 4308.9, filesize: 423690949, format_note: '1080p', dynamic_range: 'SDR' },
        { format_id: '18', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', protocol: 'https', width: 640, height: 360, language: 'ar' },
        { format_id: '399', ext: 'mp4', vcodec: 'av01.0.08M.08', acodec: 'none', protocol: 'https', width: 1920, height: 800, fps: 30, tbr: 1475, format_note: '1080p' },
        { format_id: '160', ext: 'mp4', vcodec: 'avc1.4D400C', acodec: 'none', protocol: 'https', width: 1080, height: 1920, tbr: 100 }
      ]
    })!
    expect(r.videoFormats.map((f) => f.formatId)).toEqual(['137', '399', '160'])
    expect(r.videoFormats[0]).toMatchObject({ quality: 1080, fps: 30, filesize: 423690949, filesizeIsEstimate: false, dynamicRange: 'SDR' })
    // letterbox: o note diz 1080p mesmo com 800 de altura
    expect(r.videoFormats[1]).toMatchObject({ quality: 1080, filesize: Math.round((1475 * 1000 * 100) / 8), filesizeIsEstimate: true })
    // sem note: lado menor do quadro (vertical 1080x1920 → 1080)
    expect(r.videoFormats[2].quality).toBe(1080)
    expect(r.formats).toEqual([]) // nenhum desses é só áudio
  })

  it('estima tamanho por bitrate × duração quando falta filesize', () => {
    const r = parseEnrichInfo({ id: 'x', duration: 100, format_id: '251', ext: 'webm', acodec: 'opus', abr: 128 })!
    expect(r.sizeBytes).toBe(1600000)
    expect(r.sizeIsEstimate).toBe(true)
  })

  it('classifica live e restrições', () => {
    expect(parseEnrichInfo({ id: 'x', live_status: 'is_upcoming' })?.availability).toBe('unavailable')
    expect(parseEnrichInfo({ id: 'x', availability: 'needs_auth' })?.availability).toBe('restricted')
  })
})

describe('parseYoutubeUrl', () => {
  it.each([
    ['https://www.youtube.com/playlist?list=PL123', { listId: 'PL123', videoId: null }],
    ['https://www.youtube.com/watch?v=jNQXAC9IVRw&list=PL123', { listId: 'PL123', videoId: 'jNQXAC9IVRw' }],
    ['https://youtu.be/jNQXAC9IVRw', { listId: null, videoId: 'jNQXAC9IVRw' }],
    ['https://www.youtube.com/shorts/jNQXAC9IVRw', { listId: null, videoId: 'jNQXAC9IVRw' }],
    ['não é url', { listId: null, videoId: null }]
  ])('%s', (url, expected) => {
    expect(parseYoutubeUrl(url)).toEqual(expected)
  })
})
