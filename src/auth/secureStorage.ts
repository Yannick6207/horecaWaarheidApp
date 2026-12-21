/**
 * Opslag van het refresh token (hwr_..., 30 dagen, roteert bij elke refresh).
 *
 * - Browser: webDevAdapter (dev: sessionStorage, productie: alleen geheugen).
 * - iOS/Android: Keychain / Keystore via capacitor-secure-storage-plugin.
 * - Windows/macOS (Tauri): OS-keychain via eigen Rust-commands (keyring-crate).
 *
 * Regel: dit is het ENIGE bestand dat een storage-API aanraakt voor tokens.
 * De rest van de app gebruikt alleen getSecureStorage().
 */
import { invoke as tauriInvoke } from '@tauri-apps/api/core'
import { getPlatform } from '../platform'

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
// b) Capacitor (iOS/Android): capacitor-secure-storage-plugin
// ---------------------------------------------------------------------------

/** Sleutel waaronder het refresh token in de Keychain / Keystore staat. */
export const NATIVE_REFRESH_KEY = 'hw_refresh_token'

const NOT_FOUND = 'Item with given key does not exist'

/** De plugin weigert met deze melding als de sleutel er niet is; dat is geen fout. */
function isNotFound(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : typeof (error as { message?: unknown })?.message === 'string'
        ? (error as { message: string }).message
        : ''
  return message.includes(NOT_FOUND)
}

type SecureStoragePluginApi = Pick<
  (typeof import('capacitor-secure-storage-plugin'))['SecureStoragePlugin'],
  'get' | 'set' | 'remove'
>

/**
 * Een Capacitor-plugin is een Proxy die op elke eigenschap een functie geeft, ook
 * op `then`. Geef je hem terug uit een async functie, dan ziet `await` hem als
 * promise en wacht eeuwig (de app bleef zo hangen op "Sessie herstellen…").
 * Daarom geeft de loader alleen dit gewone object terug, zonder `then`.
 */
export function wrapSecureStoragePlugin(plugin: SecureStoragePluginApi): SecureStoragePluginApi {
  return {
    get: (options) => plugin.get(options),
    set: (options) => plugin.set(options),
    remove: (options) => plugin.remove(options),
  }
}

/**
 * iOS: Keychain (niet naar iCloud gesynchroniseerd, leesbaar na de eerste ontgrendeling).
 * Android: AES-sleutel in de AndroidKeyStore; de versleutelde waarde staat in
 * SharedPreferences (cap_sec.xml, uitgesloten van Auto Backup, zie fase 2).
 *
 * De plugin wordt pas geladen als hij nodig is, dus nooit in de browser (zijn
 * web-variant gebruikt localStorage).
 *
 * @param load alleen te vervangen in tests.
 */
export function createCapacitorAdapter(
  load: () => Promise<SecureStoragePluginApi> = async () =>
    wrapSecureStoragePlugin((await import('capacitor-secure-storage-plugin')).SecureStoragePlugin),
): SecureStorage {
  return {
    async getRefreshToken() {
      try {
        const { value } = await (await load()).get({ key: NATIVE_REFRESH_KEY })
        return value || null
      } catch (error) {
        if (isNotFound(error)) return null
        throw new Error('Veilige opslag kon niet gelezen worden.')
      }
    },
    async setRefreshToken(token: string) {
      try {
        await (await load()).set({ key: NATIVE_REFRESH_KEY, value: token })
      } catch {
        throw new Error('Veilige opslag kon niet beschreven worden.')
      }
    },
    async clearRefreshToken() {
      try {
        await (await load()).remove({ key: NATIVE_REFRESH_KEY })
      } catch (error) {
        if (isNotFound(error)) return
        throw new Error('Veilige opslag kon niet gewist worden.')
      }
    },
  }
}

// ---------------------------------------------------------------------------
// c) Tauri (Windows/macOS): OS-keychain via eigen Rust-commands
// ---------------------------------------------------------------------------

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

/**
 * De Rust-kant (src-tauri, fase 3) bewaart het token met de keyring-crate in
 * Windows Credential Manager / macOS Keychain. Commands:
 *   refresh_token_get   -> string | null
 *   refresh_token_set   { token }
 *   refresh_token_clear
 *
 * @param invoke alleen te vervangen in tests.
 */
export function createTauriAdapter(
  invoke: Invoke = tauriInvoke,
): SecureStorage {
  return {
    async getRefreshToken() {
      return (await invoke<string | null>('refresh_token_get')) || null
    },
    async setRefreshToken(token: string) {
      await invoke('refresh_token_set', { token })
    },
    async clearRefreshToken() {
      await invoke('refresh_token_clear')
    },
  }
}

// ---------------------------------------------------------------------------
// Keuze
// ---------------------------------------------------------------------------

let selected: SecureStorage | null = null

/** Kiest één keer de adapter voor het huidige platform. Geen terugval op web. */
export function getSecureStorage(): SecureStorage {
  if (!selected) {
    const platform = getPlatform()
    if (platform === 'tauri') selected = createTauriAdapter()
    else if (platform === 'capacitor-ios' || platform === 'capacitor-android') selected = createCapacitorAdapter()
    else selected = createWebDevAdapter()
  }
  return selected
}
