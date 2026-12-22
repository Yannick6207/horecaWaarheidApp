import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, getAccessToken, setAccessToken } from '../auth/accessToken'
import { onSessionEnded } from '../auth/session'
import { BASE, auth, callsTo, expired, fakeStorage, json, me, mockFetch, reused, tokenPair, url } from '../test/helpers'
import { api, parseContentDispositionFilename } from './client'

vi.mock('../auth/secureStorage', async () => {
  const { fakeStorage } = await import('../test/helpers')
  return { getSecureStorage: () => fakeStorage.adapter }
})

let ended: ReturnType<typeof vi.fn>
let unsubscribe: () => void

beforeEach(() => {
  clearAccessToken()
  setAccessToken('hwa_old', 900)
  fakeStorage.reset('hwr_old')
  ended = vi.fn()
  unsubscribe = onSessionEnded(ended)
})

afterEach(() => {
  unsubscribe()
  vi.unstubAllGlobals()
})

describe('API-client', () => {
  it('stuurt het Bearer-token mee', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, me))

    expect(await api.me()).toEqual(me)
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/me`)
    expect(auth(fetchMock.mock.calls[0])).toBe('Bearer hwa_old')
  })

  it('401 -> refresh -> retry slaagt', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(json(200, tokenPair(1)))
      .mockResolvedValueOnce(json(200, me))

    expect(await api.me()).toEqual(me)

    const [first, refresh, retry] = fetchMock.mock.calls
    expect(auth(first)).toBe('Bearer hwa_old')
    expect(url(refresh)).toBe(`${BASE}/auth/refresh`)
    expect(auth(retry)).toBe('Bearer hwa_new1')
    expect(fakeStorage.value).toBe('hwr_new1')
    expect(ended).not.toHaveBeenCalled()
  })

  it('401 -> refresh -> retry ook 401 -> logout, geen verdere pogingen', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(401, expired)) // /me
      .mockResolvedValueOnce(json(200, tokenPair(1))) // /auth/refresh
      .mockResolvedValueOnce(json(401, expired)) // /me retry
      .mockResolvedValueOnce(json(401, expired)) // /auth/logout

    await expect(api.me()).rejects.toMatchObject({ status: 401 })

    expect(callsTo(fetchMock, '/auth/refresh')).toHaveLength(1)
    expect(callsTo(fetchMock, '/me')).toHaveLength(2)
    expect(callsTo(fetchMock, '/auth/logout')).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()
    expect(ended).toHaveBeenCalled()
  })

  it('401 -> refresh afgewezen -> logout, geen retry', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(401, expired)).mockResolvedValueOnce(json(401, reused))

    await expect(api.me()).rejects.toMatchObject({ code: 'hw_api_token_reused' })

    expect(callsTo(fetchMock, '/me')).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()
    expect(ended).toHaveBeenCalled()
  })

  it('401 -> refresh faalt door netwerkfout -> geen logout, tokens blijven', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(401, expired)).mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(api.me()).rejects.toMatchObject({ status: 0 })
    expect(fakeStorage.value).toBe('hwr_old')
    expect(ended).not.toHaveBeenCalled()
  })

  it('drie gelijktijdige 401s geven maar één refresh', async () => {
    const fetchMock = mockFetch()
    let resolveRefresh!: (r: Response) => void
    const refreshResponse = new Promise<Response>((r) => (resolveRefresh = r))

    fetchMock.mockImplementation(async (input, init) => {
      const target = String(input)
      if (target.endsWith('/auth/refresh')) return refreshResponse
      const header = ((init?.headers ?? {}) as Record<string, string>).Authorization
      if (header === 'Bearer hwa_old') return json(401, expired)
      return target.includes('/dashboard') ? json(200, { has_data: false }) : json(200, me)
    })

    const all = Promise.all([api.me(), api.dashboard(), api.me()])
    await vi.waitFor(() => expect(callsTo(fetchMock, '/auth/refresh')).toHaveLength(1))
    // Geef de andere twee 401's de tijd om binnen te komen terwijl de refresh loopt.
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(4))
    resolveRefresh(json(200, tokenPair(1)))

    expect(await all).toEqual([me, { has_data: false }, me])
    expect(callsTo(fetchMock, '/auth/refresh')).toHaveLength(1)
    expect(fakeStorage.value).toBe('hwr_new1')
  })

  it('ververst proactief als het access token binnen 60 seconden verloopt', async () => {
    setAccessToken('hwa_old', 30)
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, tokenPair(1))).mockResolvedValueOnce(json(200, me))

    await api.me()

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/auth/refresh`)
    expect(auth(fetchMock.mock.calls[1])).toBe('Bearer hwa_new1')
  })

  it('proactieve refresh faalt tijdelijk: gaat door met het nog geldige token', async () => {
    setAccessToken('hwa_old', 30)
    const fetchMock = mockFetch()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(json(200, me))

    expect(await api.me()).toEqual(me)
    expect(auth(fetchMock.mock.calls[1])).toBe('Bearer hwa_old')
  })

  it('na herstart (geen access token in het geheugen) eerst refresh, dan het request', async () => {
    clearAccessToken()
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, tokenPair(1))).mockResolvedValueOnce(json(200, me))

    await api.me()
    expect(callsTo(fetchMock, '/me')).toHaveLength(1)
    expect(auth(fetchMock.mock.calls[1])).toBe('Bearer hwa_new1')
  })

  it('foutmeldingen bevatten geen tokens', async () => {
    mockFetch().mockResolvedValueOnce(
      json(500, { code: 'boom', message: 'Fout met Bearer hwa_secret123 en hwr_secret456' }),
    )

    const error = (await api.me().catch((e: unknown) => e)) as Error
    expect(error.message).not.toMatch(/hwa_secret|hwr_secret/)
    expect(error.message).toContain('hwa_***')
  })
})

describe('parseContentDispositionFilename', () => {
  it('leest filename, ook zonder aanhalingstekens', () => {
    expect(parseContentDispositionFilename('attachment; filename="rapport-2026-12.pdf"')).toBe('rapport-2026-12.pdf')
    expect(parseContentDispositionFilename('attachment; filename=export.csv')).toBe('export.csv')
  })

  it('filename* (UTF-8) gaat voor filename', () => {
    expect(parseContentDispositionFilename("attachment; filename=\"x.pdf\"; filename*=UTF-8''maand%20%E2%80%93%20rapport.pdf")).toBe('maand – rapport.pdf')
  })

  it('geen mappen of stuurtekens; zonder naam null', () => {
    expect(parseContentDispositionFilename('attachment; filename="../../etc/passwd"')).toBe('passwd')
    expect(parseContentDispositionFilename('attachment; filename="C:\\\\temp\\\\a.xls"')).toBe('a.xls')
    expect(parseContentDispositionFilename('attachment; filename=".."')).toBeNull()
    expect(parseContentDispositionFilename('attachment')).toBeNull()
    expect(parseContentDispositionFilename(null)).toBeNull()
  })
})
