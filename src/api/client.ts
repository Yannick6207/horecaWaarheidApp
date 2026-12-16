import { WebTokenStorage } from '../auth/tokenStorage'
import { createApiClient } from './api'

/**
 * De gedeelde API-client van de app.
 *
 * Voor Capacitor/Tauri wordt hier later een andere TokenStorage ingeplugd
 * (en VITE_API_BASE wordt dan de volledige https-URL).
 */
export const tokenStorage = new WebTokenStorage()

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_BASE || '/wp-json/horecawaarheid/v1',
  storage: tokenStorage,
  deviceName: 'Webbrowser',
})
