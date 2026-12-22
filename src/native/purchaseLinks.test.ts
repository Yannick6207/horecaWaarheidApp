import { describe, expect, it } from 'vitest'
import { canShowPurchaseOptions } from './purchaseLinks'

describe('canShowPurchaseOptions', () => {
  it('alleen in de browser en Tauri, niet in de iOS- en Android-app (besluit open vraag 2)', () => {
    expect(canShowPurchaseOptions('web')).toBe(true)
    expect(canShowPurchaseOptions('tauri')).toBe(true)
    expect(canShowPurchaseOptions('capacitor-ios')).toBe(false)
    expect(canShowPurchaseOptions('capacitor-android')).toBe(false)
  })
})
