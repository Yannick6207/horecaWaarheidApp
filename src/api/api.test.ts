import { describe, expect, it, vi } from 'vitest'
import { MemoryTokenStorage, type StoredTokens } from '../auth/tokenStorage'
import { ApiError, createApiClient } from './api'

const BASE = '/wp-json/horecawaarheid/v1'

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

function tokenPair(n: number) {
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

const expired = { code: 'hw_api_token_expired', message: 'Token verlopen. Vernieuw je sessie.', data: { status: 401 } }

const me = { id: 7, email: 'eigenaar@example.nl', display_name: 'Eigenaar', two_factor_enabled: false, subscription: null }

function setup(initial: StoredTokens = { accessToken: 'hwa_old', refreshToken: 'hwr_old' }) {
  const storage = new MemoryTokenStorage(initial)
  const fetchMock = vi.fn<typeof fetch>()
  const onSessionExpired = vi.fn()
  const client = createApiClient({ baseUrl: BASE, storage, fetch: fetchMock, onSessionExpired })
  return { storage, fetchMock, onSessionExpired, client }
}

function url(call: Parameters<typeof fetch>): string {
  return String(call[0])
}

function authHeader(call: Parameters<typeof fetch>): string | undefined {
  const headers = (call[1]?.headers ?? {}) as Record<string, string>
  return headers.Authorization
}

function refreshCalls(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>) {
  return fetchMock.mock.calls.filter((call) => url(call).endsWith('/auth/refresh'))
}

describe('API-laag', () => {
  it('1. stuurt het Bearer-token mee', async () => {
    const { client, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(json(200, me))

    const result = await client.me()

    expect(result).toEqual(me)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/me`)
    expect(authHeader(fetchMock.mock.calls[0])).toBe('Bearer hwa_old')
  })

  it('2. 401 -> refresh -> opnieuw proberen, tweede poging slaagt', async () => {
    const { client, fetchMock, storage } = setup()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(json(200, tokenPair(1)))
      .mockResolvedValueOnce(json(200, me))

    const result = await client.me()

    expect(result).toEqual(me)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    const [first, refresh, retry] = fetchMock.mock.calls
    expect(authHeader(first)).toBe('Bearer hwa_old')
    expect(url(refresh)).toBe(`${BASE}/auth/refresh`)
    expect(authHeader(refresh)).toBeUndefined()
    expect(JSON.parse(String(refresh[1]?.body))).toEqual({ refresh_token: 'hwr_old' })
    expect(url(retry)).toBe(`${BASE}/me`)
    expect(authHeader(retry)).toBe('Bearer hwa_new1')

    expect(await storage.get()).toEqual({ accessToken: 'hwa_new1', refreshToken: 'hwr_new1' })
  })

  it('2b. probeert maar één keer opnieuw: een tweede 401 wordt een ApiError', async () => {
    const { client, fetchMock } = setup()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(json(200, tokenPair(1)))
      .mockResolvedValueOnce(json(401, expired))

    await expect(client.me()).rejects.toMatchObject({ status: 401, code: 'hw_api_token_expired' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(refreshCalls(fetchMock)).toHaveLength(1)
  })

  it('3. drie gelijktijdige 401s geven maar één refresh-call', async () => {
    const { client, fetchMock, storage } = setup()

    let resolveRefresh!: (response: Response) => void
    const refreshResponse = new Promise<Response>((resolve) => {
      resolveRefresh = resolve
    })

    fetchMock.mockImplementation(async (input, init) => {
      const target = String(input)
      if (target.endsWith('/auth/refresh')) return refreshResponse
      const auth = ((init?.headers ?? {}) as Record<string, string>).Authorization
      if (auth === 'Bearer hwa_old') return json(401, expired)
      if (auth === 'Bearer hwa_new1') {
        return target.includes('/dashboard') ? json(200, { has_data: false }) : json(200, me)
      }
      return json(500, { code: 'unexpected', message: 'onverwacht' })
    })

    const all = Promise.all([client.me(), client.dashboard(), client.me()])

    // Laat de drie 401's binnenkomen terwijl de refresh nog loopt.
    await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1))
    resolveRefresh(json(200, tokenPair(1)))

    const [a, b, c] = await all
    expect(a).toEqual(me)
    expect(b).toEqual({ has_data: false })
    expect(c).toEqual(me)
    expect(refreshCalls(fetchMock)).toHaveLength(1)
    expect(await storage.get()).toEqual({ accessToken: 'hwa_new1', refreshToken: 'hwr_new1' })
  })

  it('4. een mislukte refresh wist de tokens en geeft een uitgelogde status', async () => {
    const { client, fetchMock, storage, onSessionExpired } = setup()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(
        json(401, { code: 'hw_api_token_reused', message: 'Deze sessie is beëindigd. Log opnieuw in.', data: { status: 401 } }),
      )

    await expect(client.me()).rejects.toMatchObject({ status: 401, code: 'hw_api_token_reused' })

    expect(await storage.get()).toEqual({ accessToken: null, refreshToken: null })
    expect(await client.hasStoredSession()).toBe(false)
    expect(onSessionExpired).toHaveBeenCalledTimes(1)
    // Geen nieuwe poging na een mislukte refresh.
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('5. geen refresh bij een 401 van /auth/login', async () => {
    const { client, fetchMock, storage, onSessionExpired } = setup()
    fetchMock.mockResolvedValueOnce(
      json(401, { code: 'hw_api_invalid_login', message: 'Onjuiste inloggegevens.', data: { status: 401 } }),
    )

    await expect(client.login('test@example.nl', 'fout')).rejects.toMatchObject({
      status: 401,
      code: 'hw_api_invalid_login',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(refreshCalls(fetchMock)).toHaveLength(0)
    // Geen (oud) Bearer-token naar /auth/login.
    expect(authHeader(fetchMock.mock.calls[0])).toBeUndefined()
    expect(onSessionExpired).not.toHaveBeenCalled()
    expect(await storage.get()).toEqual({ accessToken: 'hwa_old', refreshToken: 'hwr_old' })
  })

  it('5b. geen refresh bij een 401 van /auth/two-factor', async () => {
    const { client, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(
      json(401, {
        code: 'hw_2fa_expired',
        message: 'De verificatiecode is verlopen. Log opnieuw in.',
        data: { status: 401, restart_login: true },
      }),
    )

    const error = await client.verifyTwoFactor('challenge', '123456').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'hw_2fa_expired', restartLogin: true })
    expect(refreshCalls(fetchMock)).toHaveLength(0)
  })

  it('6. een 429 geeft een ApiError met retryAfter', async () => {
    const { client, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(
      json(
        429,
        {
          code: 'hw_api_rate_limited',
          message: 'Te veel inlogpogingen. Probeer het later opnieuw.',
          data: { status: 429, retry_after: 600 },
        },
        { 'Retry-After': '542' },
      ),
    )

    const error = await client.login('test@example.nl', 'geheim').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 429,
      code: 'hw_api_rate_limited',
      message: 'Te veel inlogpogingen. Probeer het later opnieuw.',
      retryAfter: 542,
    })
    expect(refreshCalls(fetchMock)).toHaveLength(0)
  })

  it('slaat tokens op na een login zonder 2FA', async () => {
    const { client, fetchMock, storage } = setup({ accessToken: null, refreshToken: null })
    fetchMock.mockResolvedValueOnce(json(200, { ...tokenPair(2), user: me }))

    const result = await client.login('test@example.nl', 'geheim')

    expect(result.status).toBe('authenticated')
    expect(await storage.get()).toEqual({ accessToken: 'hwa_new2', refreshToken: 'hwr_new2' })
  })

  it('logout wist de tokens ook als de request faalt', async () => {
    const { client, fetchMock, storage } = setup()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await client.logout()

    expect(await storage.get()).toEqual({ accessToken: null, refreshToken: null })
  })
})
