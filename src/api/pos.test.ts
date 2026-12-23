import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { ApiError } from './http'
import { posApi } from './pos'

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

const connection = {
  id: 5,
  provider: 'test',
  provider_label: 'Testkassa',
  provider_available: true,
  label: 'Bar',
  external_location_id: '',
  status: 'error',
  status_label: 'Fout bij laatste poging',
  last_error: { code: 'hw_pos_timeout', message: 'De kassa reageerde niet op tijd.' },
  last_attempt_at: '2026-12-23T05:00:00+00:00',
  last_success_at: null,
  created_at: '2026-12-22T10:00:00+00:00',
  updated_at: '2026-12-23T05:00:00+00:00',
}

describe('kassakoppeling-API', () => {
  it('GET /pos/providers met Bearer-token; velden krijgen standaardwaarden', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, { can_use: true, providers: [{ id: 'test', label: 'Testkassa', fields: [{ key: 'api_key', label: 'API-sleutel', type: 'secret', required: true }, { key: 'x', type: 'raar' }] }] }),
    )

    const res = await posApi.providers()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/pos/providers`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(call[1]?.credentials).toBe('omit')
    expect(res.can_use).toBe(true)
    expect(res.providers[0].fields).toEqual([
      { key: 'api_key', label: 'API-sleutel', type: 'secret', required: true, options: [] },
      { key: 'x', label: 'x', type: 'text', required: false, options: [] },
    ])
  })

  it('GET /pos/connections normaliseert koppelingen en ontbrekende lijsten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { can_use: false, max_connections: 10, connections: [connection] }))
    fetchMock.mockResolvedValueOnce(json(200, { can_use: true }))

    const res = await posApi.connections()
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/pos/connections`)
    // Zonder auth (oudere server): een kassa met velden.
    expect(res).toEqual({ can_use: false, max_connections: 10, connections: [{ ...connection, auth: 'fields' }] })

    expect((await posApi.connections()).connections).toEqual([])
  })

  it('POST /pos/connections stuurt de inloggegevens mee en geeft de koppeling met de test terug', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(201, { connection: { ...connection, status: 'active', last_error: null }, test: { ok: true, error: null } }))

    const input = { provider: 'test', label: 'Bar', external_location_id: '', credentials: { api_key: 'geheim', scenario: '' } }
    const res = await posApi.create(input)

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/pos/connections`)
    expect(call[1]?.method).toBe('POST')
    expect(body(call)).toEqual(input)
    expect(res.test).toEqual({ ok: true, error: null })
    expect(res.connection.status).toBe('active')
  })

  it('400 hw_pos_invalid_request geeft de veldfouten, ook voor inloggegevens', async () => {
    mockFetch().mockResolvedValueOnce(
      json(400, { code: 'hw_pos_invalid_request', message: 'Controleer de gemarkeerde velden.', data: { status: 400, fields: { 'credentials.api_key': 'Vul dit veld in.' } } }),
    )

    const err = (await posApi.create({ provider: 'test', label: '', external_location_id: '', credentials: {} }).catch((e: unknown) => e)) as ApiError

    expect(err).toBeInstanceOf(ApiError)
    expect(err.fields).toEqual({ 'credentials.api_key': 'Vul dit veld in.' })
  })

  it('wijzigen stuurt alleen de meegegeven velden; zonder test is test null', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { connection: { ...connection, status: 'disabled' } }))

    const res = await posApi.update(5, { status: 'disabled' })

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/pos/connections/5`)
    expect(call[1]?.method).toBe('POST')
    expect(body(call)).toEqual({ status: 'disabled' })
    expect(res.test).toBeNull()
  })

  it('verwijderen en testen via POST', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { deleted: true, id: 5 }))
    fetchMock.mockResolvedValueOnce(json(200, { ok: false, error: { code: 'hw_pos_timeout', message: 'De kassa reageerde niet op tijd.' }, connection }))

    await posApi.remove(5)
    const test = await posApi.test(5)

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/pos/connections/5/delete`)
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST')
    expect(url(fetchMock.mock.calls[1])).toBe(`${BASE}/pos/connections/5/test`)
    expect(test.ok).toBe(false)
    expect(test.error?.code).toBe('hw_pos_timeout')
  })

  it('importeren stuurt from en to; 429 geeft retryAfter', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, {
        ok: true,
        from: '2026-12-20',
        to: '2026-12-21',
        imported: 2,
        failed: 0,
        days: [
          { date: '2026-12-20', ok: true, sync_status: 'synced', sync_status_label: 'Verwerkt in je dagregistratie.', error: null },
          { date: '2026-12-21', ok: true, sync_status: 'skipped_manual', sync_status_label: 'Niet verwerkt.', error: null },
        ],
        connection,
      }),
    )
    fetchMock.mockResolvedValueOnce(
      json(429, { code: 'hw_api_rate_limited', message: 'Even geduld.', data: { status: 429, retry_after: 42 } }, { 'Retry-After': '42' }),
    )

    const res = await posApi.importRevenue(5, { from: '2026-12-20', to: '2026-12-21' })
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/pos/connections/5/import`)
    expect(body(fetchMock.mock.calls[0])).toEqual({ from: '2026-12-20', to: '2026-12-21' })
    expect(res.days.map((d) => d.sync_status)).toEqual(['synced', 'skipped_manual'])

    const err = (await posApi.importRevenue(5, { from: '2026-12-20', to: '2026-12-20' }).catch((e: unknown) => e)) as ApiError
    expect(err.status).toBe(429)
    expect(err.retryAfter).toBe(42)
  })

  it('omzet: periode in de query, zonder periode geen query', async () => {
    const fetchMock = mockFetch()
    const day = { date: '2026-12-20', gross_cents: 1090, net_cents: 1000, vat_cents: 90, vat_lines: [{ rate: 900, gross_cents: 1090, net_cents: 1000, vat_cents: 90 }], sync_status: 'synced', sync_status_label: 'Verwerkt.', synced_at: null }
    fetchMock.mockResolvedValueOnce(json(200, { connection_id: 5, from: '2026-12-01', to: '2026-12-31', days: [day] }))
    fetchMock.mockResolvedValueOnce(json(200, { connection_id: 5, from: '2026-12-10', to: '2026-12-23', days: [] }))

    const res = await posApi.revenue(5, { from: '2026-12-01', to: '2026-12-31' })
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/pos/connections/5/revenue?from=2026-12-01&to=2026-12-31`)
    expect(res.days[0]).toEqual({ ...day, imported_at: null, updated_at: null })

    await posApi.revenue(5)
    expect(url(fetchMock.mock.calls[1])).toBe(`${BASE}/pos/connections/5/revenue`)
  })

  it('een kassa met inloggen heeft auth oauth en geen velden; een verdwenen kassa auth null', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { can_use: true, providers: [{ id: 'test_oauth', label: 'Testkassa (inloggen)', auth: 'oauth', fields: [{ key: 'x' }] }] }))
    fetchMock.mockResolvedValueOnce(json(200, { can_use: true, max_connections: 10, connections: [{ ...connection, auth: 'oauth' }, { ...connection, id: 6, auth: null, provider_available: false }] }))

    expect((await posApi.providers()).providers[0]).toEqual({ id: 'test_oauth', label: 'Testkassa (inloggen)', auth: 'oauth', fields: [], icon: null })
    expect((await posApi.connections()).connections.map((c) => c.auth)).toEqual(['oauth', null])
  })

  it('icoon: alleen een data:-afbeelding (svg, png, webp) telt, anders null', async () => {
    const svg = 'data:image/svg+xml;base64,PHN2Zy8+'
    const providers = [
      { id: 'a', label: 'A', auth: 'oauth', icon: svg },
      { id: 'b', label: 'B', auth: 'oauth', icon: 'data:image/png;base64,iVBORw0KGgo=' },
      { id: 'c', label: 'C', auth: 'oauth', icon: 'https://voorbeeld.nl/logo.svg' },
      { id: 'd', label: 'D', auth: 'oauth', icon: 'data:text/html;base64,PHA+' },
      { id: 'e', label: 'E', auth: 'oauth', icon: 'data:image/svg+xml,<svg onload=x>' },
      { id: 'f', label: 'F', auth: 'oauth', icon: 42 },
    ]
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { can_use: true, providers }))
    const icons = (await posApi.providers()).providers.map((p) => p.icon)
    expect(icons).toEqual([svg, 'data:image/png;base64,iVBORw0KGgo=', null, null, null, null])
  })

  it('POST /pos/oauth/start stuurt provider en label of connection_id', async () => {
    const fetchMock = mockFetch()
    const session = { session_id: 'a'.repeat(32), start_url: 'https://horecawaarheid.nl/?hw_pos_oauth=start&session=' + 'a'.repeat(32), expires_at: '2026-12-23T20:10:00+00:00', poll_interval: 2 }
    fetchMock.mockResolvedValueOnce(json(201, session))
    fetchMock.mockResolvedValueOnce(json(201, { ...session, poll_interval: undefined }))

    expect(await posApi.oauthStart({ provider: 'test_oauth', label: 'Bar' })).toEqual(session)
    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/pos/oauth/start`)
    expect(call[1]?.method).toBe('POST')
    expect(JSON.parse(String(call[1]?.body))).toEqual({ provider: 'test_oauth', label: 'Bar' })

    expect((await posApi.oauthStart({ connection_id: 5 })).poll_interval).toBe(2)
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ connection_id: 5 })
  })

  it('GET /pos/oauth/status geeft de stand, met koppeling en test als het gelukt is', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { status: 'pending', error: null, connection: null, test: null, expires_at: '2026-12-23T20:10:00+00:00' }))
    fetchMock.mockResolvedValueOnce(json(200, { status: 'connected', error: null, connection: { ...connection, auth: 'oauth', status: 'active', last_error: null }, test: { ok: true, error: null }, expires_at: null }))
    fetchMock.mockResolvedValueOnce(json(200, { status: 'denied', error: { code: 'hw_pos_oauth_denied', message: 'Geen toestemming.' } }))
    fetchMock.mockResolvedValueOnce(json(200, { status: 'iets' }))

    const pending = await posApi.oauthStatus('abc')
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/pos/oauth/status?session=abc`)
    expect(pending).toEqual({ status: 'pending', error: null, connection: null, test: null, expires_at: '2026-12-23T20:10:00+00:00' })

    const connected = await posApi.oauthStatus('abc')
    expect(connected.status).toBe('connected')
    expect(connected.connection?.auth).toBe('oauth')
    expect(connected.test).toEqual({ ok: true, error: null })

    expect(await posApi.oauthStatus('abc')).toEqual({ status: 'denied', error: { code: 'hw_pos_oauth_denied', message: 'Geen toestemming.' }, connection: null, test: null, expires_at: null })
    // Een onbekende stand telt als mislukt, zodat de app niet blijft wachten.
    expect((await posApi.oauthStatus('abc')).status).toBe('failed')
  })
})
