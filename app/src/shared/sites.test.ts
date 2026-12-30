import { describe, expect, it } from 'vitest'
import { fileTitle, instagramTitle, isInstagramUrl, parseInstagramUrl, siteOf, siteTemplate, siteVideoId, watchUrl } from './sites'

describe('parseInstagramUrl', () => {
  it.each([
    ['https://www.instagram.com/p/DhYKiFOIybs/', 'DhYKiFOIybs'],
    ['https://www.instagram.com/reel/DhYKiFOIybs/?igsh=abc%3D%3D', 'DhYKiFOIybs'],
    [' https://instagram.com/reels/DhYKiFOIybs ', 'DhYKiFOIybs'],
    ['https://www.instagram.com/crimson_4227/reel/DhYKiFOIybs/', 'DhYKiFOIybs'],
    ['https://www.instagram.com/tv/DhYKiFOIybs/', 'DhYKiFOIybs'],
    ['https://www.instagram.com/crimson_4227/', null],
    ['https://www.instagram.com/stories/crimson_4227/123456/', null],
    ['https://www.instagram.com/reels/audio/123456789/', null],
    ['https://instagram.com.exemplo.net/p/DhYKiFOIybs/', null],
    ['https://www.youtube.com/watch?v=jNQXAC9IVRw', null],
    ['texto', null]
  ])('%s → %s', (url, code) => {
    expect(parseInstagramUrl(url)).toBe(code)
  })

  it('perfil é do Instagram, mesmo sem ser um post', () => {
    expect(isInstagramUrl('https://www.instagram.com/crimson_4227/')).toBe(true)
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
})

describe('instagramTitle', () => {
  it('autor + 1ª linha com texto da legenda', () => {
    expect(instagramTitle('ana', '✨\n  Meu   vídeo \nresto', 'abc')).toBe('ana - Meu vídeo')
  })
  it('sem legenda usa o código', () => {
    expect(instagramTitle('ana', null, 'abc')).toBe('ana - abc')
  })
  it('corta legenda longa sem quebrar emoji', () => {
    expect(instagramTitle('ana', `a${'😀'.repeat(100)}`, 'abc')).toBe(`ana - a${'😀'.repeat(79)}…`)
  })
})

describe('nome do arquivo', () => {
  it('Instagram leva o código do post; YouTube não muda', () => {
    expect(siteTemplate('ig:abcde', '%(title)s.%(ext)s')).toBe('%(title)s [%(id)s].%(ext)s')
    expect(siteTemplate('ig:abcde', '%(id)s.%(ext)s')).toBe('%(id)s.%(ext)s')
    expect(siteTemplate('jNQXAC9IVRw', '%(title)s.%(ext)s')).toBe('%(title)s.%(ext)s')
    expect(fileTitle('ig:abcde', 'x')).toBe('x [abcde]')
    expect(fileTitle('jNQXAC9IVRw', 'x')).toBe('x')
  })
})
