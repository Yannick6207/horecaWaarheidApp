import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { adviceApi } from './advice'
import { ApiError } from './http'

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

describe('adviezen-API', () => {
  it('GET /advice?period= met Bearer-token, zonder nonce of cookies', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { period: 'week', has_data: true, advices: [], priorities: [], periods: [] }))

    const res = await adviceApi.overview('week')

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/advice?period=week`)
    expect(call[1]?.method ?? 'GET').toBe('GET')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(res).toMatchObject({ period: 'week', has_data: true })
  })

  it('ontbrekende lijsten worden lege lijsten, ook de redenen per kaart', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { period: 'latest', has_data: true, advices: [{ title: 'Marge blijven monitoren', tone: 'green' }] }))

    const res = await adviceApi.overview('latest')

    expect(res.periods).toEqual([])
    expect(res.priorities).toEqual([])
    expect(res.advices[0].reasons).toEqual([])
  })

  it('400 bij een ongeldige periode komt als ApiError terug', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(400, { code: 'rest_invalid_param', message: 'Ongeldige parameter(s): period', data: { status: 400 } }))

    const err = await adviceApi.overview('latest').catch((e: unknown) => e)

    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(400)
    expect((err as ApiError).code).toBe('rest_invalid_param')
  })
})
