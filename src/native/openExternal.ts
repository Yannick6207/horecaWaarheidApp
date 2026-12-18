/**
 * Opent een pagina van de website buiten de app:
 * - browser: nieuw tabblad
 * - iOS/Android: in-app browser (SFSafariViewController / Custom Tabs) via @capacitor/browser
 * - Tauri: standaardbrowser via tauri-plugin-opener (scope: alleen horecawaarheid.nl)
 *
 * Alleen URL's van de eigen website; al het andere wordt geweigerd.
 */
import { SITE_URL } from '../config'
import { getPlatform } from '../platform'

export function isSiteUrl(url: string): boolean {
  return url === SITE_URL || url.startsWith(`${SITE_URL}/`)
}

export async function openExternal(url: string): Promise<void> {
  if (!isSiteUrl(url)) throw new Error('openExternal: alleen pagina’s van de eigen website')

  const platform = getPlatform()
  if (platform === 'tauri') {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
  } else if (platform === 'capacitor-ios' || platform === 'capacitor-android') {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}
