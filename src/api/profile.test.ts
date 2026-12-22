import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { ApiError } from './http'
import { profileApi } from './profile'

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

describe('profiel-API', () => {
  it('GET /profile met Bearer-token, zonder nonce of cookies; ontbrekende lijsten worden lege lijsten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { fields: [{ key: 'bedrijfsnaam', label: 'Bedrijfsnaam', kind: 'text', value: 'Demo' }], guidelines: { type: 'cafe' } }))

    const res = await profileApi.get()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/profile`)
    expect(call[1]?.method ?? 'GET').toBe('GET')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(res.fields[0].options).toEqual([])
    expect(res.guidelines).toEqual({ type: 'cafe', type_label: '', has_latest_entry: false, rows: [] })
  })

  it('POST /profile met de velden als JSON', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { fields: [], guidelines: { type: 'cafe', rows: [] }, message: 'Bedrijfsprofiel is opgeslagen.' }))

    const res = await profileApi.save({ bedrijfsnaam: 'Café', plaats: 'Zwolle' })

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/profile`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(body(call)).toEqual({ bedrijfsnaam: 'Café', plaats: 'Zwolle' })
    expect(res.message).toBe('Bedrijfsprofiel is opgeslagen.')
  })

  it('400 hw_profile_invalid geeft de meldingen per veld', async () => {
    mockFetch().mockResolvedValueOnce(
      json(400, { code: 'hw_profile_invalid', message: 'Controleer de gemarkeerde velden.', data: { status: 400, fields: { plaats: 'Gebruik alleen tekst, geen cijfers.' } } }),
    )

    const err = (await profileApi.save({ plaats: 'Zwolle2' }).catch((e: unknown) => e)) as ApiError

    expect(err).toBeInstanceOf(ApiError)
    expect(err.code).toBe('hw_profile_invalid')
    expect(err.fields).toEqual({ plaats: 'Gebruik alleen tekst, geen cijfers.' })
  })
})
