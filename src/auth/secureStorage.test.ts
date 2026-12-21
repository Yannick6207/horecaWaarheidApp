import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEV_REFRESH_KEY,
  NATIVE_REFRESH_KEY,
  createCapacitorAdapter,
  createTauriAdapter,
  createWebDevAdapter,
  getSecureStorage,
  wrapSecureStoragePlugin,
} from './secureStorage'

afterEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})

describe('secureStorage', () => {
  it('kiest in de browser de web-adapter', async () => {
    const storage = getSecureStorage()
    await storage.setRefreshToken('hwr_x')
    expect(await storage.getRefreshToken()).toBe('hwr_x')
    await storage.clearRefreshToken()
  })

  it('dev: sessionStorage onder hw_dev_refresh, nooit localStorage', async () => {
    const storage = createWebDevAdapter(true)
    await storage.setRefreshToken('hwr_dev')

    expect(sessionStorage.getItem(DEV_REFRESH_KEY)).toBe('hwr_dev')
    expect(localStorage.length).toBe(0)

    await storage.clearRefreshToken()
    expect(sessionStorage.getItem(DEV_REFRESH_KEY)).toBeNull()
    expect(await storage.getRefreshToken()).toBeNull()
  })

  it('productie-web: alleen in het geheugen', async () => {
    const storage = createWebDevAdapter(false)
    await storage.setRefreshToken('hwr_prod')

    expect(await storage.getRefreshToken()).toBe('hwr_prod')
    expect(sessionStorage.length).toBe(0)
    expect(localStorage.length).toBe(0)
  })

  it('capacitor: get/set/remove onder één sleutel; ontbrekende sleutel = null', async () => {
    const store = new Map<string, string>()
    const notFound = () => Promise.reject(new Error('Item with given key does not exist'))
    const plugin = {
      get: vi.fn(({ key }: { key: string }) => (store.has(key) ? Promise.resolve({ value: store.get(key)! }) : notFound())),
      set: vi.fn(({ key, value }: { key: string; value: string }) => {
        store.set(key, value)
        return Promise.resolve({ value: true })
      }),
      remove: vi.fn(({ key }: { key: string }) => (store.delete(key) ? Promise.resolve({ value: true }) : notFound())),
    }
    const storage = createCapacitorAdapter(async () => plugin)

    expect(await storage.getRefreshToken()).toBeNull()
    await storage.setRefreshToken('hwr_cap')
    expect(store.get(NATIVE_REFRESH_KEY)).toBe('hwr_cap')
    expect(await storage.getRefreshToken()).toBe('hwr_cap')
    await storage.clearRefreshToken()
    await storage.clearRefreshToken() // tweede keer: sleutel bestaat niet meer, geen fout
    expect(await storage.getRefreshToken()).toBeNull()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('capacitor: andere fouten gaan door, zonder het token in de melding', async () => {
    const plugin = {
      get: () => Promise.reject(new Error('Keychain error -25308')),
      set: () => Promise.reject(new Error('kapot hwr_geheim')),
      remove: () => Promise.reject(new Error('kapot')),
    }
    const storage = createCapacitorAdapter(async () => plugin)
    await expect(storage.getRefreshToken()).rejects.toThrow('Veilige opslag kon niet gelezen worden.')
    await expect(storage.setRefreshToken('hwr_geheim')).rejects.toThrow(/^Veilige opslag kon niet beschreven worden\.$/)
    await expect(storage.clearRefreshToken()).rejects.toThrow('Veilige opslag kon niet gewist worden.')
  })

  it('capacitor: een plugin-proxy met `then` laat de loader niet hangen', async () => {
    // Zoals de echte Capacitor-Proxy: elke eigenschap is een functie, ook `then`,
    // en die rondt nooit af.
    const proxy = new Proxy({} as Record<string, unknown>, {
      get: (_target, prop) => {
        if (prop === 'then') return () => {}
        if (prop === 'get') return () => Promise.resolve({ value: 'hwr_proxy' })
        return () => Promise.resolve({ value: true })
      },
    }) as unknown as Parameters<typeof wrapSecureStoragePlugin>[0]

    const storage = createCapacitorAdapter(async () => wrapSecureStoragePlugin(proxy))
    const result = await Promise.race([
      storage.getRefreshToken(),
      new Promise((resolve) => setTimeout(() => resolve('HANGT'), 200)),
    ])
    expect(result).toBe('hwr_proxy')
  })

  it('tauri: roept de keychain-commands aan', async () => {
    const invoke = vi.fn(async (command: string) => (command === 'refresh_token_get' ? 'hwr_tauri' : null))
    const storage = createTauriAdapter(invoke as never)

    expect(await storage.getRefreshToken()).toBe('hwr_tauri')
    await storage.setRefreshToken('hwr_nieuw')
    await storage.clearRefreshToken()
    expect(invoke.mock.calls).toEqual([
      ['refresh_token_get'],
      ['refresh_token_set', { token: 'hwr_nieuw' }],
      ['refresh_token_clear'],
    ])
  })
})
