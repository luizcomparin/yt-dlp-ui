import { describe, expect, it } from 'vitest'
import { compareVersions, isNewer, parseVersion } from './version'

describe('parseVersion', () => {
  it('aceita com e sem "v" e com pré-versão', () => {
    expect(parseVersion('v1.2.3')).toEqual({ nums: [1, 2, 3], pre: '' })
    expect(parseVersion('0.4.0')).toEqual({ nums: [0, 4, 0], pre: '' })
    expect(parseVersion('1.0.0-beta.2')).toEqual({ nums: [1, 0, 0], pre: 'beta.2' })
  })

  it('rejeita o que não é versão', () => {
    expect(parseVersion('')).toBeNull()
    expect(parseVersion('latest')).toBeNull()
    expect(parseVersion('v1.x')).toBeNull()
  })
})

describe('compareVersions / isNewer', () => {
  it('compara numericamente, não como texto', () => {
    expect(isNewer('v0.10.0', '0.9.0')).toBe(true)
    expect(isNewer('0.9.0', '0.10.0')).toBe(false)
  })

  it('versões iguais (com ou sem "v") não geram aviso', () => {
    expect(compareVersions('v0.3.0', '0.3.0')).toBe(0)
    expect(isNewer('v0.3.0', '0.3.0')).toBe(false)
  })

  it('partes ausentes valem 0', () => {
    expect(compareVersions('1.2', '1.2.0')).toBe(0)
    expect(isNewer('1.2.1', '1.2')).toBe(true)
  })

  it('pré-versão é mais antiga que a final', () => {
    expect(isNewer('1.0.0', '1.0.0-beta.1')).toBe(true)
    expect(isNewer('1.0.0-beta.1', '1.0.0')).toBe(false)
    expect(isNewer('1.0.0-beta.10', '1.0.0-beta.2')).toBe(true)
  })

  it('versão inválida nunca gera aviso', () => {
    expect(isNewer('lixo', '0.3.0')).toBe(false)
    expect(isNewer('v1.0.0', 'dev')).toBe(false)
  })
})
