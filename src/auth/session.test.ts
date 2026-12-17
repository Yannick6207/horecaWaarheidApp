import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BASE, auth, body, callsTo, expired, fakeStorage, json, me, mockFetch, reused, tokenPair, url } from '../test/helpers'
import { clearAccessToken, getAccessToken, setAccessToken } from './accessToken'
import {
  cancelTwoFactor,
  login,
  logout,
  onSessionEnded,
  refreshAccessToken,
  restoreSession,
  verifyTwoFactor,
} from './session'

vi.mock('./secureStorage', async () => {
  const { fakeStorage } = await import('../test/helpers')
  return { getSecureStorage: () => fakeStorage.adapter }
})

let ended: ReturnType<typeof vi.fn>
let unsubscribe: () => void

beforeEach(() => {
  clearAccessToken()
  cancelTwoFactor()
  fakeStorage.reset('hwr_old')
  ended = vi.fn()
  unsubscribe = onSessionEnded(ended)
})

afterEach(() => {
  unsubscribe()
  vi.unstubAllGlobals()
  sessionStorage.clear()
  localStorage.clear()
})

describe('refreshAccessToken: single-flight', () => {
  it('drie gelijktijdige aanroepen geven één /auth/refresh en delen dezelfde promise', async () => {
    const fetchMock = mockFetch()
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise((r) => (resolve = r)))

    const a = refreshAccessToken()
    const b = refreshAccessToken()
    const c = refreshAccessToken()
    expect(b).toBe(a)
    expect(c).toBe(a)

    // Wacht tot het request echt verstuurd is, dan pas antwoorden.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    resolve(json(200, tokenPair(1)))
    await Promise.all([a, b, c])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(getAccessToken()).toBe('hwa_new1')
  })

  it('na afloop kan er weer een nieuwe refresh starten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, tokenPair(1))).mockResolvedValueOnce(json(200, tokenPair(2)))

    await refreshAccessToken()
    await refreshAccessToken()

    expect(callsTo(fetchMock, '/auth/refresh')).toHaveLength(2)
  })
})

describe('geroteerd refresh token', () => {
  it('slaat het NIEUWE refresh token direct op en gebruikt het bij de volgende refresh', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, tokenPair(1))).mockResolvedValueOnce(json(200, tokenPair(2)))

    await refreshAccessToken()
    expect(body(fetchMock.mock.calls[0])).toEqual({ refresh_token: 'hwr_old' })
    expect(fakeStorage.value).toBe('hwr_new1')

    await refreshAccessToken()
    expect(body(fetchMock.mock.calls[1])).toEqual({ refresh_token: 'hwr_new1' })
    expect(fakeStorage.value).toBe('hwr_new2')
    expect(fakeStorage.log).toEqual(['set:hwr_new1', 'set:hwr_new2'])
  })

  it('stuurt het refresh token in de body, nooit in de URL of als Bearer', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, tokenPair(1)))

    await refreshAccessToken()

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/auth/refresh`)
    expect(auth(fetchMock.mock.calls[0])).toBeUndefined()
  })

  it('logout tijdens een lopende refresh wist ook het nieuwe tokenpaar', async () => {
    const fetchMock = mockFetch()
    let resolve!: (r: Response) => void
    fetchMock.mockImplementation((input) =>
      String(input).endsWith('/auth/refresh') ? new Promise((r) => (resolve = r)) : Promise.resolve(json(200, {})),
    )

    const pending = refreshAccessToken()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    // Uitloggen terwijl de refresh nog loopt: logout wacht op dezelfde refresh.
    const loggingOut = logout()
    resolve(json(200, tokenPair(1)))
    await pending.catch(() => undefined)
    await loggingOut

    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()
  })
})

describe('restoreSession', () => {
  it('zonder refresh token: false, geen request', async () => {
    fakeStorage.reset(null)
    const fetchMock = mockFetch()

    expect(await restoreSession()).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('succes: access token in het geheugen, nieuw refresh token opgeslagen', async () => {
    mockFetch().mockResolvedValueOnce(json(200, tokenPair(1)))

    expect(await restoreSession()).toBe(true)
    expect(getAccessToken()).toBe('hwa_new1')
    expect(fakeStorage.value).toBe('hwr_new1')
  })

  it('401: refresh token gewist, UI gemeld (-> loginscherm)', async () => {
    mockFetch().mockResolvedValueOnce(json(401, reused))

    expect(await restoreSession()).toBe(false)
    expect(fakeStorage.value).toBeNull()
    expect(ended).toHaveBeenCalled()
  })

  it('ongeldig opgeslagen token: gewist zonder request', async () => {
    fakeStorage.reset('rommel')
    const fetchMock = mockFetch()

    expect(await restoreSession()).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(fakeStorage.value).toBeNull()
    expect(ended).toHaveBeenCalled()
  })

  it('netwerkfout: gooit, maar het refresh token blijft staan', async () => {
    mockFetch().mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(restoreSession()).rejects.toMatchObject({ status: 0, code: 'network_error' })
    expect(fakeStorage.value).toBe('hwr_old')
    expect(ended).not.toHaveBeenCalled()
  })
})

describe('login en 2FA', () => {
  it('login zonder 2FA: access token in het geheugen, refresh token via setRefreshToken', async () => {
    fakeStorage.reset(null)
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { ...tokenPair(2), user: me }))

    const result = await login('test@example.nl', 'geheim')

    expect(result.status).toBe('authenticated')
    expect(auth(fetchMock.mock.calls[0])).toBeUndefined()
    expect(getAccessToken()).toBe('hwa_new2')
    expect(fakeStorage.log).toEqual(['set:hwr_new2'])
  })

  it('login met 2FA slaat nog niets op; verifyTwoFactor wel', async () => {
    fakeStorage.reset(null)
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(200, twoFactorRequired))
      .mockResolvedValueOnce(json(200, { ...tokenPair(3), user: me }))

    const outcome = await login('test@example.nl', 'geheim')
    expect(outcome.status).toBe('two_factor_required')
    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()

    await verifyTwoFactor('123456')
    expect(body(fetchMock.mock.calls[1])).toMatchObject({ challenge_token: 'hwc_challenge1', code: '123456' })
    expect(getAccessToken()).toBe('hwa_new3')
    expect(fakeStorage.value).toBe('hwr_new3')
  })

  it('geen 401-refresh bij een fout van /auth/login', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(401, { code: 'hw_api_invalid_login', message: 'Onjuist.', data: { status: 401 } }))

    await expect(login('a@b.nl', 'fout')).rejects.toMatchObject({ code: 'hw_api_invalid_login' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fakeStorage.value).toBe('hwr_old')
  })

  it('tokens komen niet in localStorage, sessionStorage of cookies', async () => {
    mockFetch().mockResolvedValueOnce(json(200, { ...tokenPair(4), user: me }))

    await login('test@example.nl', 'geheim')

    const everything = [
      ...Object.values({ ...localStorage }),
      ...Object.values({ ...sessionStorage }),
      document.cookie,
    ].join(' ')
    expect(everything).not.toContain('hwa_')
    expect(everything).not.toContain('hwr_')
  })
})

const twoFactorRequired = {
  status: 'two_factor_required',
  challenge_token: 'hwc_challenge1',
  expires_in: 600,
  delivery: 'email',
}

describe('2FA-uitdaging alleen in het geheugen', () => {
  it('login geeft de UI geen challenge token, alleen verloopmoment en kanaal', async () => {
    mockFetch().mockResolvedValueOnce(json(200, twoFactorRequired))

    const outcome = await login('test@example.nl', 'geheim')

    expect(outcome).toEqual({ status: 'two_factor_required', expiresAt: expect.any(Number), delivery: 'email' })
    expect(JSON.stringify(outcome)).not.toContain('hwc_challenge1')
  })

  it('het challenge token komt niet in localStorage, sessionStorage of cookies', async () => {
    mockFetch().mockResolvedValueOnce(json(200, twoFactorRequired))

    await login('test@example.nl', 'geheim')

    const everything = [...Object.values({ ...localStorage }), ...Object.values({ ...sessionStorage }), document.cookie].join(' ')
    expect(everything).not.toContain('hwc_challenge1')
    expect(sessionStorage.length).toBe(0)
    expect(localStorage.length).toBe(0)
  })

  it('zonder lopende 2FA-stap (bijv. na herladen): restartLogin, geen request', async () => {
    const fetchMock = mockFetch()

    await expect(verifyTwoFactor('123456')).rejects.toMatchObject({ code: 'hw_2fa_expired', restartLogin: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('verlopen 2FA-stap: restartLogin, geen request', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock = mockFetch()
      fetchMock.mockResolvedValueOnce(json(200, twoFactorRequired))
      await login('test@example.nl', 'geheim')

      vi.advanceTimersByTime(601_000)

      await expect(verifyTwoFactor('123456')).rejects.toMatchObject({ restartLogin: true })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancelTwoFactor wist de stap', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, twoFactorRequired))
    await login('test@example.nl', 'geheim')

    cancelTwoFactor()

    await expect(verifyTwoFactor('123456')).rejects.toMatchObject({ restartLogin: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('foute code: de stap blijft staan; geblokkeerd (restart_login): de stap is weg', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(200, twoFactorRequired))
      .mockResolvedValueOnce(json(401, { code: 'hw_2fa_invalid', message: 'Fout.', data: { status: 401, restart_login: false } }))
      .mockResolvedValueOnce(json(401, { code: 'hw_2fa_locked', message: 'Geblokkeerd.', data: { status: 401, restart_login: true } }))
    await login('test@example.nl', 'geheim')

    await expect(verifyTwoFactor('111111')).rejects.toMatchObject({ code: 'hw_2fa_invalid' })
    await expect(verifyTwoFactor('222222')).rejects.toMatchObject({ code: 'hw_2fa_locked' })
    await expect(verifyTwoFactor('333333')).rejects.toMatchObject({ code: 'hw_2fa_expired' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})

describe('logout', () => {
  it('roept /auth/logout aan met Bearer en wist daarna alles', async () => {
    setAccessToken('hwa_live', 900)
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { status: 'logged_out' }))

    await logout()

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/auth/logout`)
    expect(auth(fetchMock.mock.calls[0])).toBe('Bearer hwa_live')
    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('wist alles ook als de server niet bereikbaar is', async () => {
    setAccessToken('hwa_live', 900)
    mockFetch().mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(logout()).resolves.toBeUndefined()
    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()
  })

  it('wist alles ook als de server 401 geeft', async () => {
    setAccessToken('hwa_live', 900)
    mockFetch().mockResolvedValue(json(401, expired))

    await logout()
    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()
  })

  it('access token verlopen: eerst verversen, zodat de server de sessie echt intrekt', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, tokenPair(1))).mockResolvedValueOnce(json(200, { status: 'logged_out' }))

    await logout()

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/auth/refresh`)
    expect(url(fetchMock.mock.calls[1])).toBe(`${BASE}/auth/logout`)
    expect(auth(fetchMock.mock.calls[1])).toBe('Bearer hwa_new1')
    expect(getAccessToken()).toBeNull()
    expect(fakeStorage.value).toBeNull()
  })
})
