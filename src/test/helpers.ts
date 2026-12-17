import { vi } from 'vitest'
import type { SecureStorage } from '../auth/secureStorage'

/** In-memory SecureStorage voor tests; houdt bij wat er gebeurde. */
export const fakeStorage = {
  value: null as string | null,
  log: [] as string[],
  reset(value: string | null = null) {
    this.value = value
    this.log = []
  },
  adapter: null as unknown as SecureStorage,
}
fakeStorage.adapter = {
  async getRefreshToken() {
    return fakeStorage.value
  },
  async setRefreshToken(token: string) {
    fakeStorage.value = token
    fakeStorage.log.push(`set:${token}`)
  },
  async clearRefreshToken() {
    fakeStorage.value = null
    fakeStorage.log.push('clear')
  },
}

export const BASE = '/wp-json/horecawaarheid/v1'

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

export function tokenPair(n: number) {
  return {
    status: 'authenticated',
    token_type: 'Bearer',
    access_token: `hwa_new${n}`,
    expires_in: 900,
    refresh_token: `hwr_new${n}`,
    refresh_expires_in: 2592000,
    session_id: 'session-1',
  }
}

export const expired = { code: 'hw_api_token_expired', message: 'Token verlopen.', data: { status: 401 } }
export const reused = { code: 'hw_api_token_reused', message: 'Sessie beëindigd.', data: { status: 401 } }
export const me = { id: 7, email: 'eigenaar@example.nl', display_name: 'Eigenaar', two_factor_enabled: false, subscription: null }

export type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>

export function mockFetch(): FetchMock {
  const fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

type Call = Parameters<typeof fetch>
export const url = (call: Call) => String(call[0])
export const auth = (call: Call) => ((call[1]?.headers ?? {}) as Record<string, string>).Authorization
export const body = (call: Call) => JSON.parse(String(call[1]?.body))
export const callsTo = (fetchMock: FetchMock, path: string) => fetchMock.mock.calls.filter((c) => url(c) === `${BASE}${path}`)
