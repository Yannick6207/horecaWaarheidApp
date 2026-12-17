/**
 * Alleen voor Capacitor (iOS/Android):
 * - Android-terugknop: terug in de navigatie; op een beginscherm de app sluiten.
 * - Hervatten (appStateChange): access token zo nodig verversen.
 */
import { refreshSessionIfNeeded } from '../api/client'
import { getPlatform } from '../platform'

/** Schermen waarop "terug" de app sluit. */
const START_SCREENS = new Set(['/', '/login', '/dashboard'])

export function backButtonAction(pathname: string, canGoBack: boolean): 'back' | 'exit' {
  return !START_SCREENS.has(pathname) && canGoBack ? 'back' : 'exit'
}

export async function setupCapacitorLifecycle(): Promise<void> {
  const platform = getPlatform()
  if (platform !== 'capacitor-android' && platform !== 'capacitor-ios') return

  const { App } = await import('@capacitor/app')

  await App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) void refreshSessionIfNeeded()
  })

  if (platform === 'capacitor-android') {
    await App.addListener('backButton', ({ canGoBack }) => {
      if (backButtonAction(window.location.pathname, canGoBack) === 'back') window.history.back()
      else void App.exitApp()
    })
  }
}
