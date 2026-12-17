/**
 * Op welk platform draait de app?
 *
 * - web               gewone browser (ook de Vite-dev-server)
 * - capacitor-ios     iOS-app (origin capacitor://localhost)
 * - capacitor-android Android-app (origin https://localhost)
 * - tauri             Windows-app (http://tauri.localhost) of macOS-app (tauri://localhost)
 */
import { Capacitor } from '@capacitor/core'
import { isTauri } from '@tauri-apps/api/core'

export type Platform = 'web' | 'capacitor-ios' | 'capacitor-android' | 'tauri'

export function detectPlatform(): Platform {
  if (isTauri()) return 'tauri'
  if (Capacitor.isNativePlatform()) {
    const native = Capacitor.getPlatform()
    if (native === 'ios') return 'capacitor-ios'
    if (native === 'android') return 'capacitor-android'
  }
  return 'web'
}

let cached: Platform | null = null

/** Het platform, één keer bepaald. */
export function getPlatform(): Platform {
  cached ??= detectPlatform()
  return cached
}

export function isNativeApp(platform: Platform = getPlatform()): boolean {
  return platform !== 'web'
}

/** Naam van dit apparaat, zichtbaar bij de sessies in WordPress. */
export function deviceName(platform: Platform = getPlatform()): string {
  switch (platform) {
    case 'capacitor-ios':
      return 'iOS-app'
    case 'capacitor-android':
      return 'Android-app'
    case 'tauri':
      return /Mac/i.test(navigator.userAgent) ? 'macOS-app' : 'Windows-app'
    default:
      return 'Webbrowser'
  }
}
