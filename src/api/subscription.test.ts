import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { ApiError } from './http'
import { subscriptionApi } from './subscription'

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

const file = (text: string, headers: Record<string, string>) => new Response(new TextEncoder().encode(text), { status: 200, headers })

describe('abonnement-API', () => {
  it('GET /subscription met Bearer-token, zonder nonce of cookies; ontbrekend verbruik wordt een lege lijst', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { plan: 'basic', name: 'Basic', status_label: 'Actief', can_cancel: true, manage_url: 'https://horecawaarheid.nl/abonnementen/' }))

    const res = await subscriptionApi.get()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/subscription`)
    expect(call[1]?.method ?? 'GET').toBe('GET')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(res.usage).toEqual([])
    expect(res.manage_url).toBe('https://horecawaarheid.nl/abonnementen/')
  })

  it('GET /subscription/payments met pagina en filters; lege filters gaan niet mee', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(200, { items: [{ id: 1 }], page: 2, per_page: 10, total: 11, total_pages: 2, filters: { statuses: [{ key: 'paid', label: 'Betaald' }] } }))
      .mockResolvedValueOnce(json(200, { page: 1, total: 0, total_pages: 1 }))

    const res = await subscriptionApi.payments(2, { status: 'paid', plan: 'basic' })
    const empty = await subscriptionApi.payments(1, { status: '', plan: '' })

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/subscription/payments?page=2&status=paid&plan=basic`)
    expect(res.items).toHaveLength(1)
    expect(res.filters.statuses).toEqual([{ key: 'paid', label: 'Betaald' }])
    expect(res.filters.plans).toEqual([])
    expect(url(fetchMock.mock.calls[1])).toBe(`${BASE}/subscription/payments?page=1`)
    expect(empty.items).toEqual([])
    expect(empty.filters).toEqual({ statuses: [], plans: [] })
  })

  it('GET /invoices met pagina en statusfilter', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { items: [], page: 1, per_page: 10, total: 0, total_pages: 1, filters: { statuses: [] } }))

    const res = await subscriptionApi.invoices(1, { status: 'open' })

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/invoices?page=1&status=open`)
    expect(res.total_pages).toBe(1)
  })

  it('GET /invoices/{id}/pdf: bytes en naam uit Content-Disposition, anders het factuurnummer', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(file('%PDF-1.4', { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="HW-2026-0007.pdf"' }))
      .mockResolvedValueOnce(file('%PDF', {}))

    const res = await subscriptionApi.invoicePdf({ id: 7, invoice_number: 'HW-2026-0007' })
    const fallback = await subscriptionApi.invoicePdf({ id: 8, invoice_number: 'HW-2026-0008' })

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/invoices/7/pdf`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(new TextDecoder().decode(res.data)).toBe('%PDF-1.4')
    expect(res.filename).toBe('HW-2026-0007.pdf')
    expect(res.contentType).toBe('application/pdf')
    expect(fallback.filename).toBe('HW-2026-0008.pdf')
    expect(fallback.contentType).toBe('application/pdf')
  })

  it('404 bij een factuur van een ander geeft een ApiError', async () => {
    mockFetch().mockResolvedValueOnce(json(404, { code: 'hw_invoice_not_found', message: 'Factuur niet gevonden.', data: { status: 404 } }))

    const err = (await subscriptionApi.invoicePdf({ id: 99, invoice_number: 'X' }).catch((e: unknown) => e)) as ApiError

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(404)
    expect(err.code).toBe('hw_invoice_not_found')
  })

  it('GET /subscription/cancel-preview: opzegbaar met de bevestigingsteksten, of niet opzegbaar met een melding', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(
        json(200, {
          cancellable: true,
          name: 'Basic',
          effective_at_label: '01-03-2027',
          remaining_payments: 2,
          reasons: [{ key: 'too_expensive', label: 'Te duur' }],
          confirmation: { title: 'Weet je het zeker?', text: 'Tekst' },
        }),
      )
      .mockResolvedValueOnce(json(200, { cancellable: false, message: 'Er is geen actief betaald abonnement om op te zeggen.' }))
      .mockResolvedValueOnce(json(200, { cancellable: false, already_cancelled: true, message: 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.', reasons: [] }))

    const yes = await subscriptionApi.cancelPreview()
    const no = await subscriptionApi.cancelPreview()
    const already = await subscriptionApi.cancelPreview()

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/subscription/cancel-preview`)
    expect(yes.cancellable).toBe(true)
    if (yes.cancellable) expect(yes.confirmation).toEqual({ title: 'Weet je het zeker?', text: 'Tekst', payments: '' })
    expect(no).toEqual({ cancellable: false, already_cancelled: false, message: 'Er is geen actief betaald abonnement om op te zeggen.', reasons: [] })
    expect(already).toEqual({ cancellable: false, already_cancelled: true, message: 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.', reasons: [] })
  })

  it('POST /subscription/cancel met reden en toelichting als JSON', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { status: 'cancelled', message: 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.', subscription: { plan: 'basic' } }))

    const res = await subscriptionApi.cancel({ reason: 'not_using', note: 'Even pauze' })

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/subscription/cancel`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(body(call)).toEqual({ reason: 'not_using', note: 'Even pauze' })
    expect(res.message).toContain('blijft actief tot')
    expect(res.subscription.usage).toEqual([])
  })

  it('400 zonder reden geeft een ApiError met de veldfout', async () => {
    mockFetch().mockResolvedValueOnce(
      json(400, { code: 'hw_cancel_reason_required', message: 'Kies een reden.', data: { status: 400, fields: { reason: 'Kies een reden.' } } }),
    )

    const err = (await subscriptionApi.cancel({ reason: '', note: '' }).catch((e: unknown) => e)) as ApiError

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(400)
    expect(err.fields).toEqual({ reason: 'Kies een reden.' })
  })

  it('409 als het abonnement al is opgezegd', async () => {
    mockFetch().mockResolvedValueOnce(
      json(409, { code: 'hw_subscription_not_cancellable', message: 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.', data: { status: 409 } }),
    )

    const err = (await subscriptionApi.cancel({ reason: 'other', note: '' }).catch((e: unknown) => e)) as ApiError

    expect(err.status).toBe(409)
    expect(err.code).toBe('hw_subscription_not_cancellable')
  })
})

describe('pakketten- en add-on-API', () => {
  it('GET /subscription/plans; ontbrekende lijsten worden leeg', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, { current_plan: 'basic', plans: [{ id: 'basic', name: 'Basic', price_label: '€ 49,00 p/m', current: true }], manage_url: 'https://horecawaarheid.nl/abonnementen/' }),
    )

    const res = await subscriptionApi.plans()

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/subscription/plans`)
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(res.current_plan).toBe('basic')
    expect(res.plans[0].features).toEqual([])
    expect(res.plans[0].features_visible).toBe(7)
    expect(res.plans[0].limit_labels).toEqual([])
  })

  it('GET /subscription/plans; features_visible van de server, ongeldig wordt 7', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, {
        current_plan: 'pro',
        plans: [
          { id: 'pro', features_visible: 5, features: [{ key: 'a', label: 'A' }] },
          { id: 'plus', features_visible: 0 },
          { id: 'basic', features_visible: '7' },
        ],
        manage_url: '',
      }),
    )

    const res = await subscriptionApi.plans()

    expect(res.plans.map((plan) => plan.features_visible)).toEqual([5, 7, 7])
    expect(res.plans[0].features).toEqual([{ key: 'a', label: 'A' }])
  })

  it('GET /subscription/addons; bij Free geen producten', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { plan: 'free', available: false, message: 'Met Free kun je geen capaciteit bijkopen.' }))

    const res = await subscriptionApi.addons()

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/subscription/addons`)
    expect(res.available).toBe(false)
    expect(res.message).toBe('Met Free kun je geen capaciteit bijkopen.')
    expect(res.products).toEqual([])
    expect(res.credits).toEqual([])
    expect(res.extra_users).toEqual([])
  })

  it('POST /subscription/addons/{id}/cancel geeft de melding en de bijgewerkte add-ons', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { status: 'cancelled', message: 'De extra gebruiker is opgezegd.', addons: { available: true, extra_users: [{ id: 4, can_cancel: false }] } }))

    const res = await subscriptionApi.cancelAddon(4)

    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/subscription/addons/4/cancel`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(res.message).toBe('De extra gebruiker is opgezegd.')
    expect(res.addons.extra_users[0].can_cancel).toBe(false)
    expect(res.addons.products).toEqual([])
  })

  it('502 als Mollie faalt geeft een ApiError', async () => {
    mockFetch().mockResolvedValueOnce(json(502, { code: 'hw_addon_cancel_failed', message: 'De extra gebruiker kon niet veilig worden opgezegd.', data: { status: 502 } }))

    const err = (await subscriptionApi.cancelAddon(4).catch((e: unknown) => e)) as ApiError

    expect(err.status).toBe(502)
    expect(err.code).toBe('hw_addon_cancel_failed')
  })
})
