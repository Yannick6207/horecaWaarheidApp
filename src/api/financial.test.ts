import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { financialApi, financialDuplicate } from './financial'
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

describe('financiële-invoer-API', () => {
  it('GET /financial met Bearer-token, zonder nonce of cookies, en altijd lijsten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { currency: 'EUR', today: '2025-03-14', can_use_weekly: true }))

    const res = await financialApi.overview()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/financial`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(res).toMatchObject({ today: '2025-03-14', can_use_weekly: true, daily: [], weeks: [] })
  })

  it('daginvoer stuurt alleen de omzetvelden, weekinvoer alleen de kosten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async () => json(201, { status: 'saved', created: true, message: 'Opgeslagen', entry_id: 3, week_key: '2025-W11' }))

    await financialApi.save({ mode: 'daily', date: '2025-03-12', amounts: { omzet_9_btw: ' 109 ', inkoopkosten: '5' } })
    await financialApi.save({ mode: 'weekly', date: '2025-03-12', amounts: { inkoopkosten: '10', omzet_9_btw: '109' } }, 'add')

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/financial/entries`)
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST')
    expect(body(fetchMock.mock.calls[0])).toEqual({
      invoer_mode: 'daily',
      invoer_datum: '2025-03-12',
      omzet_0_btw: '',
      omzet_9_btw: '109',
      omzet_21_btw: '',
    })
    expect(body(fetchMock.mock.calls[1])).toEqual({
      invoer_mode: 'weekly',
      invoer_datum: '2025-03-12',
      inkoopkosten: '10',
      personeelskosten: '',
      huurkosten: '',
      overige_kosten: '',
      duplicate_action: 'add',
    })
  })

  it('POST /financial/preview geeft fields altijd als object', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { invoer_mode: 'daily', fields: [] }))

    const res = await financialApi.preview({ mode: 'daily', date: '2025-03-12', amounts: { omzet_9_btw: '218' } })

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/financial/preview`)
    expect(res.fields).toEqual({})
  })

  it('preview van weekkosten stuurt duplicate_action=add mee als er wordt opgeteld', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { invoer_mode: 'weekly', fields: {} }))

    await financialApi.preview({ mode: 'weekly', date: '2025-03-12', amounts: { inkoopkosten: '150' } }, undefined, 'add')

    expect(body(fetchMock.mock.calls[0])).toEqual({
      invoer_mode: 'weekly',
      invoer_datum: '2025-03-12',
      inkoopkosten: '150',
      personeelskosten: '',
      huurkosten: '',
      overige_kosten: '',
      duplicate_action: 'add',
    })
  })

  it('409 hw_financial_duplicate wordt een keuze met de bestaande omzet', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(409, {
        code: 'hw_financial_duplicate',
        message: 'Voor deze datum bestaat al een omzetregistratie.',
        data: {
          status: 409,
          date: '2025-03-12',
          existing: { omzet_0_btw_inclusief: 0, omzet_9_btw_inclusief: 109, omzet_21_btw_inclusief: 0, omzet: 100 },
          actions: ['add', 'replace', 'delete'],
        },
      }),
    )

    const error = await financialApi.save({ mode: 'daily', date: '2025-03-12', amounts: { omzet_9_btw: '109' } }).catch((e: unknown) => e)

    expect(financialDuplicate(error)).toEqual({
      date: '2025-03-12',
      existing: { omzet_0_btw_inclusief: 0, omzet_9_btw_inclusief: 109, omzet_21_btw_inclusief: 0, omzet: 100 },
      actions: ['add', 'replace', 'delete'],
    })
  })

  it('400 geeft veldfouten; andere fouten zijn geen duplicaat', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(400, { code: 'hw_financial_invalid', message: 'Controleer de velden.', data: { status: 400, fields: { omzet_9_btw: 'Mag niet negatief zijn.' } } }),
    )

    const error = await financialApi.save({ mode: 'daily', date: '2025-03-12', amounts: { omzet_9_btw: '-5' } }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).fields).toEqual({ omzet_9_btw: 'Mag niet negatief zijn.' })
    expect(financialDuplicate(error)).toBeNull()
    expect(financialDuplicate(new ApiError(409, 'iets_anders', 'x'))).toBeNull()
  })
})
