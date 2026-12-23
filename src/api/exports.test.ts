import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, expired, fakeStorage, json, mockFetch, tokenPair, url } from '../test/helpers'
import { exportsApi, type ExportSelection } from './exports'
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

const selection: ExportSelection = {
  format: 'pdf',
  template: 'kpi',
  period: 'previous_month',
  include_financials: true,
  include_contracts: false,
  include_advices: true,
}

const file = (text: string, headers: Record<string, string>) => new Response(new TextEncoder().encode(text), { status: 200, headers })

describe('export-API', () => {
  it('GET /exports/options met Bearer-token, zonder nonce of cookies; ontbrekende lijsten worden lege lijsten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, {
        formats: [{ key: 'pdf', label: 'PDF', available: true, upgrade_message: '' }],
        defaults: { format: 'pdf', period: 'current_month', include_financials: true, include_contracts: true, include_advices: false },
        email: 'eigenaar@example.nl',
        upgrade_url: 'https://horecawaarheid.nl/abonnementen/',
      }),
    )

    const res = await exportsApi.options()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/exports/options`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(res.formats).toHaveLength(1)
    expect(res.periods).toEqual([])
    expect(res.templates).toEqual([])
    expect(res.defaults).toEqual({ format: 'pdf', period: 'current_month', include_financials: true, include_contracts: true, include_advices: false })
    expect(res.email).toBe('eigenaar@example.nl')
  })

  it('download: alle keuzes in de query en de bestandsnaam uit Content-Disposition', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(file('%PDF-1.4', { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="horecawaarheid-kpi-rapport-7.pdf"' }))

    const res = await exportsApi.download(selection)

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(
      `${BASE}/exports?format=pdf&template=kpi&period=previous_month&include_financials=1&include_contracts=0&include_advices=1`,
    )
    expect(call[1]?.method ?? 'GET').toBe('GET')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(res.filename).toBe('horecawaarheid-kpi-rapport-7.pdf')
    expect(res.contentType).toBe('application/pdf')
    expect(new TextDecoder().decode(res.data)).toBe('%PDF-1.4')
  })

  it('download en mail: het anker van het rapportscherm gaat mee; Excel heet standaard .xlsx', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(file('PK', { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    fetchMock.mockResolvedValueOnce(json(200, { status: 'sent', email: 'eigenaar@example.nl', template: 'default' }))

    const res = await exportsApi.download({ ...selection, format: 'xls', period: 'current_month', anchor: '2026-11' })
    expect(url(fetchMock.mock.calls[0])).toBe(
      `${BASE}/exports?format=xls&period=current_month&anchor=2026-11&include_financials=1&include_contracts=0&include_advices=1`,
    )
    expect(res.filename).toBe('horecawaarheid-export.xlsx')

    await exportsApi.mail({ ...selection, template: 'default', period: 'current_month', anchor: '2026-11' })
    expect(body(fetchMock.mock.calls[1])).toMatchObject({ period: 'current_month', anchor: '2026-11' })
  })

  it('download: het sjabloon gaat alleen mee bij PDF; zonder Content-Disposition een standaardnaam', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(file('a;b', { 'Content-Type': 'text/csv; charset=UTF-8' }))

    const res = await exportsApi.download({ ...selection, format: 'csv' })

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/exports?format=csv&period=previous_month&include_financials=1&include_contracts=0&include_advices=1`)
    expect(res.filename).toBe('horecawaarheid-export.csv')
    expect(res.contentType).toBe('text/csv')
  })

  it('download: 403 zonder het formaat in het pakket wordt een ApiError met feature en upgrade_url', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(403, {
        code: 'hw_export_feature_required',
        message: 'Excel-export is beschikbaar vanaf Pro.',
        data: { status: 403, feature: 'export_xls', upgrade_url: 'https://horecawaarheid.nl/abonnementen/' },
      }),
    )

    const err = (await exportsApi.download({ ...selection, format: 'xls' }).catch((e: unknown) => e)) as ApiError

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(403)
    expect(err.code).toBe('hw_export_feature_required')
    expect(err.details?.upgrade_url).toBe('https://horecawaarheid.nl/abonnementen/')
  })

  it('download: 429 na de limiet', async () => {
    mockFetch().mockResolvedValueOnce(json(429, { code: 'hw_api_rate_limited', message: 'Te veel exportaanvragen. Probeer het zo opnieuw.', data: { status: 429 } }))

    const err = (await exportsApi.download(selection).catch((e: unknown) => e)) as ApiError

    expect(err.status).toBe(429)
    expect(err.code).toBe('hw_api_rate_limited')
  })

  it('download na 401: één refresh en dan het bestand', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(json(200, tokenPair(1)))
      .mockResolvedValueOnce(file('%PDF', { 'Content-Disposition': 'attachment; filename="r.pdf"' }))

    const res = await exportsApi.download(selection)

    expect(url(fetchMock.mock.calls[1])).toBe(`${BASE}/auth/refresh`)
    expect(auth(fetchMock.mock.calls[2])).toBe('Bearer hwa_new1')
    expect(res.filename).toBe('r.pdf')
  })

  it('mail: POST /exports/mail met de keuzes als JSON, zonder formaat', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { status: 'sent', email: 'eigenaar@example.nl', template: 'kpi' }))

    const res = await exportsApi.mail({ ...selection, format: 'csv' })

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/exports/mail`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(body(call)).toEqual({ template: 'kpi', period: 'previous_month', include_financials: true, include_contracts: false, include_advices: true })
    expect(res).toEqual({ status: 'sent', email: 'eigenaar@example.nl', template: 'kpi' })
  })

  it('mail: 500 als de mail mislukt', async () => {
    mockFetch().mockResolvedValueOnce(
      json(500, { code: 'hw_export_mail_failed', message: 'Het rapport kon niet worden verzonden. Probeer het later opnieuw.', data: { status: 500 } }),
    )

    const err = (await exportsApi.mail(selection).catch((e: unknown) => e)) as ApiError

    expect(err.status).toBe(500)
    expect(err.code).toBe('hw_export_mail_failed')
  })
})
