import { describe, expect, it, vi } from 'vitest'

// o módulo importa 'electron' (não disponível no vitest): só a função pura é testada
vi.mock('electron', () => ({ clipboard: { readText: async () => '' } }))
vi.mock('../events', () => ({ broadcast: () => {} }))
vi.mock('../settings/store', () => ({ getSettings: () => ({ clipboardWatch: true }) }))

const { supportedUrlFrom } = await import('./clipboard')

describe('supportedUrlFrom', () => {
  it.each([
    ['https://www.youtube.com/playlist?list=PL-A66xQC1W2sRXti4CGn8n0_mNRqO4_E3', true],
    ['  https://www.youtube.com/watch?v=jNQXAC9IVRw&list=PL1  ', true],
    ['https://youtu.be/jNQXAC9IVRw', true],
    ['https://music.youtube.com/watch?v=abc', true],
    ['https://m.youtube.com/shorts/jNQXAC9IVRw', true],
    ['https://www.youtube.com/@canal', false],
    ['veja https://youtu.be/jNQXAC9IVRw', false],
    ['https://vimeo.com/123', false],
    ['https://www.instagram.com/reel/DhYKiFOIybs/?igsh=x', true],
    ['https://www.instagram.com/usuario/', false],
    ['https://www.facebook.com/watch?v=1707975830982979', true],
    ['https://www.facebook.com/share/r/1CjRi8rC7c/?mibextid=wwXIfr', true],
    ['https://fb.watch/HxPu0fSyeH/', true],
    ['https://www.facebook.com/share/p/1CjRi8rC7c/', false],
    ['https://www.facebook.com/pagina', false],
    ['https://x.com/guiyudoro/status/2130623664156807299', true],
    ['https://x.com/guiyudoro', false],
    ['texto qualquer', false]
  ])('%s → %s', (text, ok) => {
    expect(supportedUrlFrom(text) !== null).toBe(ok)
  })
})
