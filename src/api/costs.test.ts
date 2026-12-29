import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { costItem, costsApi, costsDuplicate, costsManualLeading } from './costs'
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

const category = { leading: 'items', base_cents: -2000, items_cents: 30000, confirmed_count: 2, pending_count: 1, week_cents: 28000, changed_by_hand: false }

describe('kosten-API', () => {
  it('GET /costs: filters in de query; weeks is een lijst; review_flags.possible_duplicate', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(200, {
        items: [{ id: 3, category: 'inkoopkosten', status: 'pending', source: 'manual', net_cents: 5000, vat_cents: 450, gross_cents: 5450, review_flags: { possible_duplicate: true, duplicate_of: [1] }, counts: false, can_edit: true, can_delete: true }],
        pending_count: 1,
        total: 1,
        page: 1,
        per_page: 50,
        pages: 1,
        weeks: [{ week_key: '2026-W53', categories: { inkoopkosten: category } }],
        can_write: true,
        today: '2026-12-28',
      }),
    )

    const res = await costsApi.list({ status: 'pending', week_key: '2026-W53', page: 2 })

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/costs?status=pending&week_key=2026-W53&page=2`)
    expect(auth(fetchMock.mock.calls[0])).toBe('Bearer hwa_old')
    expect(res.items[0]).toMatchObject({ id: 3, net_cents: 5000, gross_cents: 5450, possible_duplicate: true, can_delete: true })
    expect(res.weeks).toHaveLength(1)
    expect(res.weeks[0].week_key).toBe('2026-W53')
    expect(res.weeks[0].categories.inkoopkosten.base_cents).toBe(-2000)
    // Ontbrekende kostensoorten krijgen nullen.
    expect(res.weeks[0].categories.huurkosten).toMatchObject({ leading: 'items', week_cents: 0 })
  })

  it('POST /costs met hele centen, zonder gross_cents', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(201, { item: { id: 9, status: 'pending' }, week: { week_key: '2026-W53', categories: {} } }))

    await costsApi.create({ category: 'huurkosten', cost_date: '2026-12-28', net_cents: 123456, vat_cents: 25926, supplier: ' Verhuurder ', document_number: '', description: '' })

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/costs`)
    expect(body(fetchMock.mock.calls[0])).toEqual({ category: 'huurkosten', cost_date: '2026-12-28', net_cents: 123456, vat_cents: 25926, supplier: 'Verhuurder', document_number: '', description: '' })
  })

  it('POST /costs/{id}/confirm stuurt allow_duplicate en resolve; de 409 wordt op code gelezen', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(409, {
        code: 'hw_costs_manual_leading',
        message: 'Handmatig weekbedrag.',
        data: { status: 409, week_key: '2026-W53', category: 'huurkosten', existing: { amount_cents: 80000 }, items: { confirmed_cents: 50000, count: 1 }, result: { add_cents: 90000, replace_cents: 60000 }, actions: ['add', 'replace'] },
      }),
    )

    const error = await costsApi.confirm(4, { allowDuplicate: true }).catch((e: unknown) => e)
    expect(body(fetchMock.mock.calls[0])).toEqual({ allow_duplicate: '1' })
    expect(error).toBeInstanceOf(ApiError)
    expect(costsManualLeading(error)).toEqual({ week_key: '2026-W53', category: 'huurkosten', existing_cents: 80000, confirmed_cents: 50000, confirmed_count: 1, add_cents: 90000, replace_cents: 60000 })
    expect(costsDuplicate(error)).toBeNull()

    fetchMock.mockResolvedValueOnce(json(200, { item: { id: 4, status: 'confirmed' }, week: { week_key: '2026-W53', categories: {} } }))
    await costsApi.confirm(4, { allowDuplicate: true, resolve: 'add' })
    expect(body(fetchMock.mock.calls[1])).toEqual({ allow_duplicate: '1', resolve: 'add' })

    // Een andere 409 is geen keuze.
    expect(costsManualLeading(new ApiError(409, 'hw_costs_busy', 'Bezet.'))).toBeNull()
  })

  it('POST /costs/confirm met ids, allow_duplicate_ids en resolutions; maximaal 100', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { results: [{ id: 1, result: 'confirmed', item: { id: 1, status: 'confirmed' } }, { id: 2, result: 'iets', error: { code: 'x', message: 'y' } }], weeks: [] }))

    const res = await costsApi.confirmMany({ ids: [1, 2], allowDuplicateIds: [2], resolutions: { '2026-W53|huurkosten': 'replace' } })
    expect(body(fetchMock.mock.calls[0])).toEqual({ ids: [1, 2], allow_duplicate_ids: [2], resolutions: { '2026-W53|huurkosten': 'replace' } })
    expect(res.results.map((r) => r.result)).toEqual(['confirmed', 'error'])

    await expect(costsApi.confirmMany({ ids: Array.from({ length: 101 }, (_, i) => i + 1) })).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('POST /costs/receipts stuurt receipt_hash en vat_lines; created true bij 201 en false bij een bestaande bon', async () => {
    const fetchMock = mockFetch()
    const lines = [{ rate: 9, net_cents: 1000, vat_cents: 90 }, { rate: 21, net_cents: 500, vat_cents: 105 }]
    fetchMock.mockResolvedValueOnce(
      json(201, {
        created: true,
        item: { id: 12, status: 'pending', source: 'receipt', net_cents: 1500, vat_cents: 195, gross_cents: 1695, vat_lines: lines },
        week: { week_key: '2026-W53', categories: {} },
        warnings: [{ code: 'contract_overlap', contract_id: 4, contract_name: 'Huur', message: 'Let op.' }],
      }),
    )
    const input = { category: 'inkoopkosten' as const, cost_date: '2026-12-28', net_cents: 1500, vat_cents: 195, supplier: ' Groothandel ', document_number: 'B-1', description: '', receipt_hash: 'a'.repeat(64), vat_lines: lines }

    const first = await costsApi.createReceipt(input)

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/costs/receipts`)
    expect(body(fetchMock.mock.calls[0])).toEqual({ category: 'inkoopkosten', cost_date: '2026-12-28', net_cents: 1500, vat_cents: 195, supplier: 'Groothandel', document_number: 'B-1', description: '', receipt_hash: 'a'.repeat(64), vat_lines: lines })
    expect(first.created).toBe(true)
    expect(first.item).toMatchObject({ id: 12, source: 'receipt', vat_lines: lines })
    expect(first.warnings.map((w) => w.code)).toEqual(['contract_overlap'])

    fetchMock.mockResolvedValueOnce(json(200, { created: false, item: { id: 12, status: 'rejected', source: 'receipt' }, week: { week_key: '2026-W53', categories: {} } }))
    const again = await costsApi.createReceipt(input)
    expect(again.created).toBe(false)
    expect(again.item.status).toBe('rejected')
  })

  it('vat_lines: lijst wordt gelezen, ontbrekend of geen lijst is null', () => {
    expect(costItem({ id: 1, vat_lines: [{ rate: '21', net_cents: 100, vat_cents: 21 }, { rate: 0, net_cents: -50.7 }] }).vat_lines).toEqual([
      { rate: 0, net_cents: 100, vat_cents: 21 },
      { rate: 0, net_cents: -50, vat_cents: 0 },
    ])
    expect(costItem({ id: 1 }).vat_lines).toBeNull()
    expect(costItem({ id: 1, vat_lines: { rate: 9 } }).vat_lines).toBeNull()
  })
})
