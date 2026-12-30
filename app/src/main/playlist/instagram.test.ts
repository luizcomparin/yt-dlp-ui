import { describe, expect, it, vi } from 'vitest'

// só a conversão do JSON é testada; `electron` (nativeImage) não existe no vitest
vi.mock('electron', () => ({ nativeImage: {} }))

const { parseInstagramPost } = await import('./instagram')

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

describe('parseInstagramPost', () => {
  it('monta a faixa com id prefixado, título da legenda e formatos', () => {
    const p = parseInstagramPost(post, URL)!
    expect(p.flat).toMatchObject({ id: 'ig:DhYKiFOIybs', title: 'crimson_4227 - Uma legenda', channel: 'crimson_4227' })
    expect(p.playlist).toMatchObject({ id: 'video:ig:DhYKiFOIybs', url: URL, isSingleVideo: true, count: 1 })
    expect(p.info).toMatchObject({ id: 'ig:DhYKiFOIybs', availability: 'available', uploadDate: '20261225' })
    expect(p.info.formats.map((f) => f.ext)).toEqual(['m4a'])
    // qualidade = lado menor do quadro (vídeo vertical)
    expect(p.info.videoFormats.map((f) => f.quality)).toEqual([540, 1080])
    expect(p.thumbnailUrl).toBe(post.thumbnail)
  })

  it('carrossel é recusado com uma mensagem clara', () => {
    expect(() => parseInstagramPost({ ...post, playlist_id: 'BQ0eAlwhDrw', playlist_count: 3 }, URL)).toThrow(/carrossel/)
  })
})
