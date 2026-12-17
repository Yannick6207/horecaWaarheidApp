/**
 * Opslag van het refresh token (hwr_..., 30 dagen, roteert bij elke refresh).
 *
 * TODO(TIJDELIJK): de webDevAdapter hieronder is alleen bedoeld voor ontwikkeling
 * in de browser. Hij is NIET veilig voor productie. In een productie-webbuild
 * houdt hij het refresh token alleen in het geheugen (dus geen sessie na herladen).
 * De echte opslag komt in capacitorAdapter (Keychain/Keystore) en tauriAdapter
 * (OS-keychain / stronghold).
 *
 * Regel: dit is het ENIGE bestand dat een storage-API aanraakt voor tokens.
 * De rest van de app gebruikt alleen getSecureStorage().
 */
import { Capacitor } from '@capacitor/core'
import { isTauri } from '@tauri-apps/api/core'

export interface SecureStorage {
  getRefreshToken(): Promise<string | null>
  setRefreshToken(token: string): Promise<void>
  clearRefreshToken(): Promise<void>
}

// ---------------------------------------------------------------------------
// a) Web (dev): TIJDELIJK
// ---------------------------------------------------------------------------

export const DEV_REFRESH_KEY = 'hw_dev_refresh'

/**
 * - Dev (import.meta.env.DEV): sessionStorage onder "hw_dev_refresh", zodat een
 *   herlaad van de pagina je niet uitlogt. Weg zodra het tabblad sluit.
 * - Productie-webbuild: alleen in het geheugen.
 * Nooit localStorage.
 *
 * @param isDev alleen te overschrijven in tests.
 */
export function createWebDevAdapter(isDev: boolean = import.meta.env.DEV): SecureStorage {
  let memory: string | null = null

  function session(): Storage | null {
    if (!isDev) return null
    try {
      return typeof sessionStorage === 'undefined' ? null : sessionStorage
    } catch {
      return null // bijv. geblokkeerd in privémodus
    }
  }

  return {
    async getRefreshToken() {
      const store = session()
      if (!store) return memory
      try {
        return store.getItem(DEV_REFRESH_KEY)
      } catch {
        return memory
      }
    },
    async setRefreshToken(token: string) {
      memory = token
      try {
        session()?.setItem(DEV_REFRESH_KEY, token)
      } catch {
        // alleen in het geheugen
      }
    },
    async clearRefreshToken() {
      memory = null
      try {
        session()?.removeItem(DEV_REFRESH_KEY)
      } catch {
        // negeren
      }
    },
  }
}

// ---------------------------------------------------------------------------
// b) Capacitor (iOS/Android): STUB
// ---------------------------------------------------------------------------

/**
 * TODO: bouwen met capacitor-secure-storage-plugin (iOS Keychain, Android Keystore).
 * Bewust geen terugval op de web-adapter: deze stub faalt luid.
 */
export const capacitorAdapter: SecureStorage = {
  async getRefreshToken() {
    notImplemented('capacitorAdapter')
  },
  async setRefreshToken() {
    notImplemented('capacitorAdapter')
  },
  async clearRefreshToken() {
    notImplemented('capacitorAdapter')
  },
}

// ---------------------------------------------------------------------------
// c) Tauri (Windows/macOS): STUB
// ---------------------------------------------------------------------------

/**
 * TODO: bouwen met een keyring-plugin (macOS Keychain / Windows Credential Manager)
 * of tauri-plugin-stronghold. Bewust geen terugval op de web-adapter.
 */
export const tauriAdapter: SecureStorage = {
  async getRefreshToken() {
    notImplemented('tauriAdapter')
  },
  async setRefreshToken() {
    notImplemented('tauriAdapter')
  },
  async clearRefreshToken() {
    notImplemented('tauriAdapter')
  },
}

function notImplemented(adapter: string): never {
  throw new Error(`${adapter}: not implemented. Veilige opslag van het refresh token is voor dit platform nog niet gebouwd.`)
}

// ---------------------------------------------------------------------------
// Keuze
// ---------------------------------------------------------------------------

let selected: SecureStorage | null = null

/** Kiest één keer de adapter voor het huidige platform. */
export function getSecureStorage(): SecureStorage {
  if (!selected) {
    if (isTauri()) selected = tauriAdapter
    else if (Capacitor.isNativePlatform()) selected = capacitorAdapter
    else selected = createWebDevAdapter()
  }
  return selected
}
