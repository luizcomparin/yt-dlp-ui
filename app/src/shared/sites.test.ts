import { describe, expect, it } from 'vitest'
import { fileTitle, isFacebookShareUrl, parsePostUrl, postTitle, siteOf, siteOfUrl, siteTemplate, siteVideoId, watchUrl } from './sites'

describe('parsePostUrl: Instagram', () => {
  it.each([
    ['https://www.instagram.com/p/DhYKiFOIybs/', 'ig:DhYKiFOIybs'],
    ['https://www.instagram.com/reel/DhYKiFOIybs/?igsh=abc%3D%3D', 'ig:DhYKiFOIybs'],
    [' https://instagram.com/reels/DhYKiFOIybs ', 'ig:DhYKiFOIybs'],
    ['https://www.instagram.com/crimson_4227/reel/DhYKiFOIybs/', 'ig:DhYKiFOIybs'],
    ['https://www.instagram.com/tv/DhYKiFOIybs/', 'ig:DhYKiFOIybs'],
    ['https://www.instagram.com/crimson_4227/', null],
    ['https://www.instagram.com/stories/crimson_4227/123456/', null],
    ['https://www.instagram.com/reels/audio/123456789/', null],
    ['https://instagram.com.exemplo.net/p/DhYKiFOIybs/', null],
    ['https://www.youtube.com/watch?v=jNQXAC9IVRw', null],
    ['texto', null]
  ])('%s → %s', (url, code) => {
    expect(parsePostUrl(url)).toBe(code)
  })

  it('perfil é do Instagram, mesmo sem ser um post', () => {
    expect(siteOfUrl('https://www.instagram.com/crimson_4227/')).toBe('instagram')
  })
})

describe('parsePostUrl: Facebook', () => {
  it.each([
    ['https://www.facebook.com/reel/1707975830982979', 'fb:1707975830982979'],
    ['https://m.facebook.com/reel/1707975830982979/?s=x', 'fb:1707975830982979'],
    ['https://www.facebook.com/watch/?v=1707975830982979', 'fb:1707975830982979'],
    ['https://www.facebook.com/watch?ref=sharing&v=1707975830982979', 'fb:1707975830982979'],
    ['https://web.facebook.com/watch/live/?v=1707975830982979', 'fb:1707975830982979'],
    ['https://pt-br.facebook.com/minha.pagina/videos/1707975830982979/', 'fb:1707975830982979'],
    ['https://www.facebook.com/pagina/videos/um-titulo/1707975830982979/', 'fb:1707975830982979'],
    ['https://www.facebook.com/story.php?story_fbid=1720321322579856&id=100044966566880', 'fb:1720321322579856'],
    ['https://www.facebook.com/story.php?story_fbid=pfbid02abc&id=1', null],
    ['https://www.facebook.com/watch/', null],
    ['https://www.facebook.com/pagina/videos/', null],
    ['https://www.facebook.com/pagina', null],
    ['https://www.facebook.com/share/r/1AbCdEfGh/', null],
    ['https://fb.watch/abc123/', null],
    ['https://facebook.com.exemplo.net/reel/1707975830982979', null],
    ['https://l.facebook.com/reel/1707975830982979', null]
  ])('%s → %s', (url, id) => {
    expect(parsePostUrl(url)).toBe(id)
  })

  it.each([
    ['https://www.facebook.com/share/r/1CjRi8rC7c/', true],
    ['https://www.facebook.com/share/v/1Esai9Pphz?mibextid=wwXIfr', true],
    ['https://m.facebook.com/share/r/1CjRi8rC7c', true],
    ['https://fb.watch/kEHRybIW2-/', true],
    ['https://fb.watch/', false],
    ['https://www.facebook.com/share/p/1CjRi8rC7c/', false],
    ['https://www.facebook.com/reel/1707975830982979', false],
    ['https://exemplo.com/share/r/1CjRi8rC7c/', false]
  ])('compartilhamento: %s → %s', (url, ok) => {
    expect(isFacebookShareUrl(url)).toBe(ok)
  })

  it('perfil e links de compartilhamento são do Facebook, mesmo sem id', () => {
    expect(siteOfUrl('https://www.facebook.com/pagina')).toBe('facebook')
    expect(siteOfUrl('https://fb.watch/abc123/')).toBe('facebook')
  })
})

describe('parsePostUrl: X', () => {
  it.each([
    ['https://x.com/guiyudoro/status/2130623664156807299', 'tw:2130623664156807299'],
    ['https://x.com/guiyudoro/status/2130623664156807299?s=20', 'tw:2130623664156807299'],
    ['https://twitter.com/guiyudoro/status/2130623664156807299/video/1', 'tw:2130623664156807299'],
    ['https://mobile.twitter.com/guiyudoro/status/2130623664156807299/', 'tw:2130623664156807299'],
    ['https://www.x.com/i/status/2130623664156807299', 'tw:2130623664156807299'],
    ['https://x.com/i/web/status/2130623664156807299', 'tw:2130623664156807299'],
    ['https://x.com/guiyudoro', null],
    ['https://x.com/guiyudoro/status/', null],
    ['https://x.com/i/spaces/1OwxWwQOPlNxQ', null],
    ['https://netflix.com/a/status/2130623664156807299', null],
    ['https://x.com.exemplo.net/a/status/2130623664156807299', null]
  ])('%s → %s', (url, id) => {
    expect(parsePostUrl(url)).toBe(id)
  })

  it('perfil é do X, mesmo sem ser um tweet', () => {
    expect(siteOfUrl('https://x.com/guiyudoro')).toBe('twitter')
  })
})

describe('ids', () => {
  it('YouTube continua com o id puro', () => {
    expect(siteOf('jNQXAC9IVRw')).toBe('youtube')
    expect(watchUrl('jNQXAC9IVRw')).toBe('https://www.youtube.com/watch?v=jNQXAC9IVRw')
  })
  it('Instagram tem prefixo', () => {
    expect(siteOf('ig:DhYKiFOIybs')).toBe('instagram')
    expect(siteVideoId('ig:DhYKiFOIybs')).toBe('DhYKiFOIybs')
    expect(watchUrl('ig:DhYKiFOIybs')).toBe('https://www.instagram.com/p/DhYKiFOIybs/')
  })
  it('Facebook tem prefixo', () => {
    expect(siteOf('fb:170797')).toBe('facebook')
    expect(siteVideoId('fb:170797')).toBe('170797')
    expect(watchUrl('fb:170797')).toBe('https://www.facebook.com/watch/?v=170797')
  })
  it('X tem prefixo', () => {
    expect(siteOf('tw:2130')).toBe('twitter')
    expect(siteVideoId('tw:2130')).toBe('2130')
    expect(watchUrl('tw:2130')).toBe('https://x.com/i/status/2130')
  })
})

describe('postTitle', () => {
  it('autor + 1ª linha com texto da legenda', () => {
    expect(postTitle('instagram', 'ana', '✨\n  Meu   vídeo \nresto', 'abc')).toBe('ana - Meu vídeo')
  })
  it('sem legenda usa o código', () => {
    expect(postTitle('instagram', 'ana', null, 'abc')).toBe('ana - abc')
    expect(postTitle('facebook', null, null, '123')).toBe('Facebook - 123')
  })
  it('X: tira os links t.co e os escapes de HTML', () => {
    expect(postTitle('twitter', 'ana', 'Tom &amp; Jerry &lt;3 https://t.co/deodPYp1NB', '1')).toBe('ana - Tom & Jerry <3')
    expect(postTitle('twitter', 'ana', 'https://t.co/deodPYp1NB', '1')).toBe('ana - 1')
  })
  it('corta legenda longa sem quebrar emoji', () => {
    expect(postTitle('instagram', 'ana', `a${'😀'.repeat(100)}`, 'abc')).toBe(`ana - a${'😀'.repeat(79)}…`)
  })
})

describe('nome do arquivo', () => {
  it('Instagram e Facebook levam o código do post; YouTube não muda', () => {
    expect(siteTemplate('ig:abcde', '%(title)s.%(ext)s')).toBe('%(title)s [%(id)s].%(ext)s')
    expect(siteTemplate('ig:abcde', '%(id)s.%(ext)s')).toBe('%(id)s.%(ext)s')
    expect(siteTemplate('jNQXAC9IVRw', '%(title)s.%(ext)s')).toBe('%(title)s.%(ext)s')
    expect(fileTitle('ig:abcde', 'x')).toBe('x [abcde]')
    expect(siteTemplate('fb:123', '%(title)s.%(ext)s')).toBe('%(title)s [%(id)s].%(ext)s')
    expect(fileTitle('fb:123', 'x')).toBe('x [123]')
    expect(fileTitle('jNQXAC9IVRw', 'x')).toBe('x')
  })
})
