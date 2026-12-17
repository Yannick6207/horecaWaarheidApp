import { afterEach, describe, expect, it } from 'vitest'
import { DEV_REFRESH_KEY, capacitorAdapter, createWebDevAdapter, getSecureStorage, tauriAdapter } from './secureStorage'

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

  it('capacitor- en tauri-stubs falen luid in plaats van terug te vallen', async () => {
    for (const adapter of [capacitorAdapter, tauriAdapter]) {
      await expect(adapter.getRefreshToken()).rejects.toThrow(/not implemented/)
      await expect(adapter.setRefreshToken('hwr_x')).rejects.toThrow(/not implemented/)
      await expect(adapter.clearRefreshToken()).rejects.toThrow(/not implemented/)
    }
  })
})
