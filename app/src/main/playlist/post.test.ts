import { describe, expect, it, vi } from 'vitest'

// só a conversão do JSON é testada; `electron` (nativeImage) não existe no vitest
vi.mock('electron', () => ({ nativeImage: {} }))

const { parsePost } = await import('./post')

const URL = 'https://www.instagram.com/reel/DhYKiFOIybs/?igsh=x'

// formatos reais (yt-dlp 2026.12.12) de um reel: sem duração, sem tamanho e com 3 mp4 prontos sem codec informado
const post = {
  id: 'DhYKiFOIybs', title: 'Video by crimson_4227', channel: 'crimson_4227', uploader: 'Crimson', upload_date: '20261225',
  description: 'Uma legenda\ncom duas linhas', thumbnail: 'https://scontent.cdninstagram.com/x.jpg',
  format_id: 'dash-2319093298635569a', ext: 'm4a', acodec: 'mp4a.40.5', abr: 69.9,
  formats: [
    { format_id: 'dash-2319093298635569a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.5', tbr: 69.9, protocol: 'https', format_note: 'DASH audio' },
    { format_id: '1', ext: 'mp4', protocol: 'https' },
    { format_id: 'dash-2319093431968889v', ext: 'mp4', width: 540, height: 960, vcodec: 'vp09.00.30.08', acodec: 'none', tbr: 1190, protocol: 'https', format_note: 'DASH video' },
    { format_id: 'dash-2319093565302209v', ext: 'mp4', width: 1080, height: 1920, vcodec: 'vp09.00.40.08', acodec: 'none', tbr: 4107, protocol: 'https', format_note: 'DASH video' }
  ]
}

describe('parsePost: Instagram', () => {
  it('monta a faixa com id prefixado, título da legenda e formatos', () => {
    const p = parsePost(post, URL, 'instagram')!
    expect(p.flat).toMatchObject({ id: 'ig:DhYKiFOIybs', title: 'crimson_4227 - Uma legenda', channel: 'crimson_4227' })
    expect(p.playlist).toMatchObject({ id: 'video:ig:DhYKiFOIybs', url: URL, isSingleVideo: true, count: 1 })
    expect(p.info).toMatchObject({ id: 'ig:DhYKiFOIybs', availability: 'available', uploadDate: '20261225' })
    expect(p.info.formats.map((f) => f.ext)).toEqual(['m4a'])
    // qualidade = lado menor do quadro (vídeo vertical)
    expect(p.info.videoFormats.map((f) => f.quality)).toEqual([540, 1080])
    expect(p.thumbnailUrl).toBe(post.thumbnail)
  })

  it('carrossel é recusado com uma mensagem clara', () => {
    expect(() => parsePost({ ...post, playlist_id: 'BQ0eAlwhDrw', playlist_count: 3 }, URL, 'instagram')).toThrow(/carrossel/)
  })
})

describe('parsePost: X', () => {
  // campos reais (yt-dlp 2026.12.12): o id é o da mídia; os mp4 prontos não informam o codec
  const url = 'https://x.com/guiyudoro/status/2130623664156807299'
  const tweet = {
    id: '2130623559445991424', display_id: '2130623664156807299', uploader: 'Doro102', uploader_id: 'guiyudoro', duration: 36.408,
    description: "Hutao 'Shoulder Boulders' https://t.co/deodPYp1NB", thumbnail: 'https://pbs.twimg.com/x.jpg?name=orig',
    formats: [
      { format_id: 'hls-audio-128000-Audio', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'none', tbr: 128 },
      { format_id: 'http-832', ext: 'mp4', protocol: 'https', width: 640, height: 360, tbr: 832 },
      { format_id: 'hls-718', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'avc1.4d401e', acodec: 'none', width: 640, height: 360, tbr: 718.13 },
      { format_id: 'hls-11023', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'avc1.640032', acodec: 'none', width: 2560, height: 1440, tbr: 11023.366 }
    ]
  }

  it('usa o id do tweet e mostra as qualidades HLS', () => {
    const p = parsePost(tweet, url, 'twitter')!
    expect(p.flat).toMatchObject({ id: 'tw:2130623664156807299', title: "Doro102 - Hutao 'Shoulder Boulders'", channel: 'Doro102' })
    expect(p.playlist.id).toBe('video:tw:2130623664156807299')
    expect(p.info.videoFormats.map((f) => [f.formatId, f.quality])).toEqual([['hls-718', 360], ['hls-11023', 1440]])
  })

  it('nos outros sites, HLS continua de fora', () => {
    expect(parsePost(tweet, url, 'facebook')!.info.videoFormats).toEqual([])
  })

  it('tweet com vários vídeos é recusado', () => {
    expect(() => parsePost({ ...tweet, playlist_id: '1' }, url, 'twitter')).toThrow(/vários vídeos/)
  })
})

describe('parsePost: Facebook', () => {
  // campos reais (yt-dlp 2026.12.12) de um reel
  const url = 'https://www.facebook.com/reel/1707975830982979'
  const reel = {
    id: '1707975830982979', title: 'Send it to me too!📸', uploader: 'imhealingmachine', upload_date: '20261229', duration: 41.708,
    description: 'Send it to me too!📸\n\n#aianime', thumbnail: 'https://scontent.xx.fbcdn.net/x.jpg',
    formats: [
      { format_id: '1530588205927793a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.5', tbr: 62.59, protocol: 'https', format_note: 'DASH audio' },
      { format_id: 'hd', ext: 'mp4', protocol: 'https' },
      { format_id: '1530816315904982v', ext: 'mp4', width: 1920, height: 1080, vcodec: 'av01.0.08M.08', acodec: 'none', tbr: 4556, protocol: 'https', format_note: 'DASH video' }
    ]
  }

  it('monta a faixa com id prefixado, título e formatos', () => {
    const p = parsePost(reel, url, 'facebook')!
    expect(p.flat).toMatchObject({ id: 'fb:1707975830982979', title: 'imhealingmachine - Send it to me too!📸', channel: 'imhealingmachine' })
    expect(p.playlist.id).toBe('video:fb:1707975830982979')
    expect(p.info.formats).toHaveLength(1)
    expect(p.info.videoFormats.map((f) => f.quality)).toEqual([1080])
  })

  it('post com vários vídeos é recusado', () => {
    expect(() => parsePost({ ...reel, playlist_id: '1' }, url, 'facebook')).toThrow(/vários vídeos/)
  })
})
