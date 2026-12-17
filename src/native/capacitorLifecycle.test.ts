import { describe, expect, it } from 'vitest'
import { backButtonAction } from './capacitorLifecycle'

describe('backButtonAction', () => {
  it('sluit de app op een beginscherm', () => {
    expect(backButtonAction('/dashboard', true)).toBe('exit')
    expect(backButtonAction('/login', true)).toBe('exit')
  })

  it('gaat terug op een ander scherm als dat kan', () => {
    expect(backButtonAction('/2fa', true)).toBe('back')
    expect(backButtonAction('/2fa', false)).toBe('exit')
  })
})
