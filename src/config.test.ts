import { describe, expect, it } from 'vitest'
import { resolveApiBaseUrl } from './config'
import { deviceName } from './platform'

const DEV = 'https://dev.horecawaarheid.nl/wp-json/horecawaarheid/v1'

describe('resolveApiBaseUrl', () => {
  it('browser: relatief pad mag (Vite-proxy of zelfde origin)', () => {
    expect(resolveApiBaseUrl('/wp-json/horecawaarheid/v1/', 'web', false)).toBe('/wp-json/horecawaarheid/v1')
  })

  it('https-URL mag overal, zonder slash aan het eind', () => {
    for (const platform of ['web', 'capacitor-ios', 'capacitor-android', 'tauri'] as const) {
      expect(resolveApiBaseUrl(`${DEV}/`, platform, false)).toBe(DEV)
    }
  })

  it('weigert een ontbrekende waarde, http en een relatief pad in een app-build', () => {
    expect(() => resolveApiBaseUrl(undefined, 'web', true)).toThrow(/ontbreekt/)
    expect(() => resolveApiBaseUrl('http://dev.horecawaarheid.nl/wp-json/horecawaarheid/v1', 'web', false)).toThrow(/https/)
    expect(() => resolveApiBaseUrl('/wp-json/horecawaarheid/v1', 'capacitor-android', false)).toThrow(/app-build/)
    expect(resolveApiBaseUrl('/wp-json/horecawaarheid/v1', 'tauri', true)).toBe('/wp-json/horecawaarheid/v1') // tauri dev
  })
})

describe('deviceName', () => {
  it('geeft per platform een herkenbare naam', () => {
    expect(deviceName('web')).toBe('Webbrowser')
    expect(deviceName('capacitor-ios')).toBe('iOS-app')
    expect(deviceName('capacitor-android')).toBe('Android-app')
  })
})
