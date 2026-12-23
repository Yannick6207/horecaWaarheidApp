import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { ApiError } from './http'
import { settingsApi } from './settings'

vi.mock('../auth/secureStorage', async () => {
  const { fakeStorage } = await import('../test/helpers')
  return { getSecureStorage: () => fakeStorage.adapter }
})

beforeEach(() => {
  clearAccessToken()
  setAccessToken('hwa_old', 900)
  fakeStorage.reset('hwr_old')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const headers = (call: Parameters<typeof fetch>) => (call[1]?.headers ?? {}) as Record<string, string>

const saved = { notifications: null, security: null, export: null, message: 'Opgeslagen.' }

describe('instellingen-API', () => {
  it('GET /settings met Bearer-token, zonder nonce of cookies; ontbrekende lijsten en blokken worden leeg', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, {
        // Een oudere server stuurt nog contracts/advice/frequency mee: die laat de app vallen.
        notifications: { kpi: true, contracts: true, advice: false, frequency: 'weekly' },
        security: { login_email: true, two_factor: false, session_timeout: '120', last_login_mail: { status: 'sent', label: 'Verzonden', time: null, time_label: '', hint: '' } },
      }),
    )

    const res = await settingsApi.get()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/settings`)
    expect(call[1]?.method ?? 'GET').toBe('GET')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(res.notifications).toEqual({ kpi: true, last_kpi_mail: null })
    expect(res.notifications?.last_kpi_mail).toBeNull()
    expect(res.security?.session_timeout_options).toEqual([])
    expect(res.security?.last_two_factor_mail).toBeNull()
    expect(res.security?.last_login_mail?.label).toBe('Verzonden')
    expect(res.export).toBeNull()
  })

  it('POST /settings/notifications stuurt alleen kpi', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, saved))

    const res = await settingsApi.saveNotifications({ kpi: false, frequency: 'daily' } as Parameters<typeof settingsApi.saveNotifications>[0])

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/settings/notifications`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(body(call)).toEqual({ kpi: false })
    expect(res.message).toBe('Opgeslagen.')
  })

  it('POST /settings/security stuurt nooit een sessietime-out mee', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, saved))

    await settingsApi.saveSecurity({ login_email: true, two_factor: true, session_timeout: '30' } as Parameters<typeof settingsApi.saveSecurity>[0])

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/settings/security`)
    expect(call[1]?.method).toBe('POST')
    expect(body(call)).toEqual({ login_email: true, two_factor: true })
  })

  it('POST /settings/export met de keuzes als JSON', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, saved))

    const input = { default_period: 'year', default_format: 'csv', include_financials: false, include_contracts: true, include_advices: true }
    await settingsApi.saveExport(input)

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/settings/export`)
    expect(call[1]?.method).toBe('POST')
    expect(body(call)).toEqual(input)
  })

  it('400 bij een ongeldige waarde geeft een ApiError', async () => {
    mockFetch().mockResolvedValueOnce(json(400, { code: 'rest_invalid_param', message: 'Ongeldige parameter(s): kpi', data: { status: 400 } }))

    const err = (await settingsApi.saveNotifications({ kpi: true }).catch((e: unknown) => e)) as ApiError

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(400)
    expect(err.code).toBe('rest_invalid_param')
  })
})
