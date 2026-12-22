import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { ApiError } from './http'
import { reportsApi } from './reports'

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

describe('rapporten-API', () => {
  it('GET /reports?period= met Bearer-token, zonder nonce of cookies; zonder anchor geen anchor-parameter', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { period: 'month', anchor: '2026-12', has_data: true, rows: [], kpis: [], insights: [], periods: [] }))

    const res = await reportsApi.overview('month', null)

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/reports?period=month`)
    expect(call[1]?.method ?? 'GET').toBe('GET')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(res).toMatchObject({ period: 'month', anchor: '2026-12', has_data: true })
  })

  it('met een anchor gaat die mee in de query', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { period: 'week', anchor: '2026-W51' }))

    await reportsApi.overview('week', '2026-W51')

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/reports?period=week&anchor=2026-W51`)
  })

  it('ontbrekende lijsten worden lege lijsten, ook de keuzes per periode', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { period: 'year', has_data: false, periods: [{ key: 'year', label: 'Jaar' }] }))

    const res = await reportsApi.overview('year', null)

    expect(res.rows).toEqual([])
    expect(res.kpis).toEqual([])
    expect(res.insights).toEqual([])
    expect(res.periods[0].anchors).toEqual([])
  })

  it('400 bij een ongeldige periode komt als ApiError terug', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(400, { code: 'rest_invalid_param', message: 'Ongeldige parameter(s): period', data: { status: 400 } }))

    const err = await reportsApi.overview('month', null).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(400)
    expect((err as ApiError).code).toBe('rest_invalid_param')
  })
})
