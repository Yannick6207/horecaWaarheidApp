import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { contractsApi } from './contracts'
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

describe('contracten-API', () => {
  it('GET /contracts met Bearer-token, zonder cookies, en altijd lijsten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { can_reanalyse: true }))

    const res = await contractsApi.list()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/contracts`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(call[1]?.credentials).toBe('omit')
    expect(res).toEqual({ contracts: [], expiry_alerts: [], can_reanalyse: true, limit_notice: '', subscription: null })
  })

  it('detail, status, opnieuw analyseren en verwijderen op de juiste routes', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async () => json(200, {}))

    await contractsApi.detail(12)
    await contractsApi.status(12)
    await contractsApi.reanalyse(12)
    await contractsApi.remove(12)

    const calls = fetchMock.mock.calls.map((c) => [c[1]?.method ?? 'GET', url(c)])
    expect(calls).toEqual([
      ['GET', `${BASE}/contracts/12`],
      ['GET', `${BASE}/contracts/12/status`],
      ['POST', `${BASE}/contracts/12/reanalyse`],
      ['POST', `${BASE}/contracts/12/delete`],
    ])
  })

  it('404 en de analyselimiet worden een ApiError met code', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(404, { code: 'hw_contract_not_found', message: 'Contract niet gevonden.', data: { status: 404 } }))
      .mockResolvedValueOnce(json(403, { code: 'hw_contract_analysis_limit', message: 'Je analyselimiet is bereikt.', data: { status: 403 } }))

    const notFound = await contractsApi.detail(1).catch((e: unknown) => e)
    const limit = await contractsApi.reanalyse(1).catch((e: unknown) => e)

    expect(notFound).toBeInstanceOf(ApiError)
    expect((notFound as ApiError).status).toBe(404)
    expect((limit as ApiError).code).toBe('hw_contract_analysis_limit')
  })
})
