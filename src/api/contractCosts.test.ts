import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, body, fakeStorage, json, mockFetch, url } from '../test/helpers'
import { contractCosts, contractCostsAfterEnd, contractCostsApi } from './contractCosts'
import { costItem } from './costs'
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

const GET = {
  contract_id: 12,
  contract_type: 'Huur',
  supported: true,
  can_write: true,
  categories: ['inkoopkosten', 'huurkosten', 'overige_kosten'],
  default_category: 'huurkosten',
  periods: ['week', '4weeks', 'month', 'quarter', 'year'],
  contract_end_date: '2026-12-01',
  needs_running_check: true,
  today: '2026-12-28',
  costs: {
    enabled: true,
    auto_confirm: true,
    category: 'huurkosten',
    supplier: 'Vastgoed BV',
    start_date: '2026-12-01',
    stop_date: null,
    enabled_from: '2026-12-28',
    amounts: [{ valid_from: '2026-12-01', period: 'month', net_cents: 200000, vat_cents: 42000 }],
    week: null,
    last_error: null,
  },
  items: [{ id: 1, category: 'huurkosten', status: 'confirmed', source: 'contract', net_cents: 46154, vat_cents: 9692, gross_cents: 55846, review_flags: [], counts: null, contract: { id: 12, name: 'Huur pand' } }],
}

describe('vaste-kosten-API', () => {
  it('GET /contracts/{id}/costs: week null, review_flags [] en counts null', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, GET))
    const data = await contractCostsApi.get(12)
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/contracts/12/costs`)
    expect(data.costs.week).toBeNull()
    expect(data.needs_running_check).toBe(true)
    expect(data.items[0]).toMatchObject({ counts: null, auto_confirmed: false, cost_overlap: false, contract_overlap: [], contract: { id: 12, name: 'Huur pand' } })
  })

  it('review_flags als object; contract (verwijderd) en zonder contract', () => {
    expect(costItem({ review_flags: { auto_confirmed: true, cost_overlap: true } })).toMatchObject({ auto_confirmed: true, cost_overlap: true })
    expect(costItem({ review_flags: { contract_overlap: [12, '13', 0] } }).contract_overlap).toEqual([12])
    expect(costItem({ source: 'contract', contract: { id: 13, name: null } }).contract).toEqual({ id: 13, name: null })
    expect(costItem({ source: 'manual', contract: null }).contract).toBeNull()
  })

  it('supported=false en onvolledige antwoorden krijgen veilige standaarden', () => {
    const data = contractCosts({ supported: false, costs: {} })
    expect(data.supported).toBe(false)
    expect(data.can_write).toBe(false)
    expect(data.costs.auto_confirm).toBe(true)
    expect(data.categories).toEqual(['inkoopkosten', 'huurkosten', 'overige_kosten'])
  })

  it('POST /contracts/{id}/costs: body met 1/0, bedrag, after_end en dry_run', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async () => json(200, GET))
    await contractCostsApi.update(
      12,
      { enabled: true, auto_confirm: false, category: 'huurkosten', supplier: ' Vastgoed BV ', stop_date: '', amount: { valid_from: '2026-12-01', period: 'month', net_cents: 200000, vat_cents: 42000 } },
      { dryRun: true },
    )
    expect(body(fetchMock.mock.calls[0])).toEqual({
      enabled: 1,
      auto_confirm: 0,
      category: 'huurkosten',
      supplier: 'Vastgoed BV',
      stop_date: '',
      valid_from: '2026-12-01',
      period: 'month',
      net_cents: 200000,
      vat_cents: 42000,
      dry_run: 1,
    })

    await contractCostsApi.update(12, { stop_date: '2026-12-16' }, { choice: { after_end: 'reject', reject_ids: [6] } })
    expect(body(fetchMock.mock.calls[1])).toEqual({ stop_date: '2026-12-16', after_end: 'reject', reject_ids: [6] })
  })

  it('amounts, amounts/delete, running en details', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async () => json(200, { ...GET, unchanged_items: [{ id: 1, week_key: '2026-W53', cost_date: '2026-12-28', status: 'confirmed', net_cents: 46154 }], rejected: [{ id: 6, status: 'error', error: 'hw_costs_busy' }] }))
    const added = await contractCostsApi.addAmount(12, { valid_from: '2026-12-21', period: 'month', net_cents: 210000, vat_cents: 44100 }, { dryRun: true })
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/contracts/12/costs/amounts`)
    expect(body(fetchMock.mock.calls[0])).toMatchObject({ valid_from: '2026-12-21', dry_run: 1 })
    expect(added.unchanged_items).toHaveLength(1)
    expect(added.rejected).toEqual([{ id: 6, status: 'error', error: 'hw_costs_busy' }])

    await contractCostsApi.deleteAmount(12, '2026-12-21')
    expect(url(fetchMock.mock.calls[1])).toBe(`${BASE}/contracts/12/costs/amounts/delete`)
    expect(body(fetchMock.mock.calls[1])).toEqual({ valid_from: '2026-12-21' })

    await contractCostsApi.running(12, { running: true, end_date: '2027-12-01' })
    expect(body(fetchMock.mock.calls[2])).toEqual({ running: 1, end_date: '2027-12-01' })
    await contractCostsApi.running(12, { running: false, stop_date: '2026-12-08' }, { choice: { after_end: 'keep' } })
    expect(body(fetchMock.mock.calls[3])).toEqual({ running: 0, stop_date: '2026-12-08', after_end: 'keep' })

    fetchMock.mockResolvedValueOnce(json(200, { contract: { id: 12, name: 'Huur pand', end_date: null, supplier: 'X' } }))
    const contract = await contractCostsApi.details(12, { end_date: '', supplier: 'X' })
    expect(url(fetchMock.mock.calls[4])).toBe(`${BASE}/contracts/12/details`)
    expect(body(fetchMock.mock.calls[4])).toEqual({ end_date: '', supplier: 'X' })
    expect(contract.supplier).toBe('X')
  })

  it('409 hw_contract_costs_after_end lezen', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(
      json(409, {
        code: 'hw_contract_costs_after_end',
        message: 'Er staat 1 kostenpost met dagen na de stopdatum.',
        data: { status: 409, stop_date: '2026-12-16', actions: ['keep', 'reject'], items: [{ id: 5, week_key: '2026-W51', cost_date: '2026-12-14', status: 'confirmed', net_cents: 46154, partial: true, proposed_net_cents: 19780 }] },
      }),
    )
    const error = await contractCostsApi.update(12, { stop_date: '2026-12-16' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(contractCostsAfterEnd(error)).toEqual({
      stop_date: '2026-12-16',
      items: [{ id: 5, week_key: '2026-W51', cost_date: '2026-12-14', status: 'confirmed', net_cents: 46154, partial: true, proposed_net_cents: 19780 }],
    })
    expect(contractCostsAfterEnd(new ApiError(409, 'hw_contract_costs_last_amount', 'x'))).toBeNull()
  })
})
