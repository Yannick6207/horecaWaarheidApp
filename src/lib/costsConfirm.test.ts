import { describe, expect, it, vi } from 'vitest'
import { costItem, costWeek, type CostBulkRequest, type CostBulkResponse, type CostBulkResult, type CostDuplicateMatch, type CostManualLeading, type CostSaved } from '../api/costs'
import { ApiError } from '../api/http'
import { confirmCost, confirmCostsInBulk, type BulkAsk, type SingleConfirmAsk } from './costsConfirm'

const WEEK = '2026-W53'

function saved(id: number): CostSaved {
  return { item: costItem({ id, status: 'confirmed', category: 'huurkosten', week_key: WEEK, counts: true }), week: costWeek({ week_key: WEEK, categories: {} }), warnings: [] }
}

const duplicate409 = () =>
  new ApiError(409, 'hw_costs_possible_duplicate', 'Mogelijk dubbel.', {
    details: { status: 409, id: 5, matches: [{ id: 3, status: 'confirmed', supplier: 'Sligro', document_number: 'F-1', cost_date: '2026-12-28', gross_cents: 1090 }] },
  })

const manual409 = (add = 90000, replace = 60000) =>
  new ApiError(409, 'hw_costs_manual_leading', 'Handmatig weekbedrag.', {
    details: {
      status: 409,
      week_key: WEEK,
      category: 'huurkosten',
      existing: { amount_cents: 80000 },
      items: { confirmed_cents: 50000, count: 1 },
      result: { add_cents: add, replace_cents: replace },
      actions: ['add', 'replace'],
    },
  })

function askSingle(duplicate: boolean, manual: 'add' | 'replace' | null): SingleConfirmAsk & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    duplicate: vi.fn(async (matches: CostDuplicateMatch[]) => {
      calls.push(`duplicate:${matches.map((m) => m.id).join(',')}`)
      return duplicate
    }),
    manual: vi.fn(async (info: CostManualLeading) => {
      calls.push(`manual:${info.existing_cents}:${info.add_cents}:${info.replace_cents}`)
      return manual
    }),
  }
}

describe('confirmCost (losse post)', () => {
  it('beide 409 na elkaar: de laatste poging stuurt allow_duplicate én resolve', async () => {
    const confirm = vi.fn().mockRejectedValueOnce(duplicate409()).mockRejectedValueOnce(manual409()).mockResolvedValueOnce(saved(5))
    const ask = askSingle(true, 'add')

    const outcome = await confirmCost(5, ask, {}, { confirm, confirmMany: vi.fn() })

    expect(outcome.kind).toBe('confirmed')
    expect(confirm.mock.calls.map((c) => c[1])).toEqual([{}, { allowDuplicate: true }, { allowDuplicate: true, resolve: 'add' }])
    expect(ask.calls).toEqual(['duplicate:3', 'manual:80000:90000:60000'])
  })

  it('ook in de andere volgorde blijven beide keuzes staan', async () => {
    const confirm = vi.fn().mockRejectedValueOnce(manual409()).mockRejectedValueOnce(duplicate409()).mockResolvedValueOnce(saved(5))
    await confirmCost(5, askSingle(true, 'replace'), {}, { confirm, confirmMany: vi.fn() })
    expect(confirm.mock.calls[confirm.mock.calls.length - 1][1]).toEqual({ resolve: 'replace', allowDuplicate: true })
  })

  it('annuleren bij de dubbele post stuurt niets meer', async () => {
    const confirm = vi.fn().mockRejectedValueOnce(duplicate409())
    const outcome = await confirmCost(5, askSingle(false, 'add'), {}, { confirm, confirmMany: vi.fn() })
    expect(outcome).toEqual({ kind: 'cancelled' })
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it('annuleren bij het handmatige weekbedrag', async () => {
    const confirm = vi.fn().mockRejectedValueOnce(manual409())
    expect(await confirmCost(5, askSingle(true, null), {}, { confirm, confirmMany: vi.fn() })).toEqual({ kind: 'cancelled' })
  })

  it('kijkt naar de code, niet naar status 409', async () => {
    const confirm = vi.fn().mockRejectedValueOnce(new ApiError(409, 'hw_costs_busy', 'Bezet.'))
    const ask = askSingle(true, 'add')
    const outcome = await confirmCost(5, ask, { allowDuplicate: true }, { confirm, confirmMany: vi.fn() })
    expect(outcome).toEqual({ kind: 'busy', options: { allowDuplicate: true }, message: 'Bezet.' })
    expect(ask.calls).toEqual([])

    const stale = vi.fn().mockRejectedValueOnce(new ApiError(409, 'hw_costs_invalid_state', 'Geweigerd.'))
    expect(await confirmCost(5, ask, {}, { confirm: stale, confirmMany: vi.fn() })).toEqual({ kind: 'stale', code: 'hw_costs_invalid_state', message: 'Geweigerd.' })

    const gone = vi.fn().mockRejectedValueOnce(new ApiError(404, 'hw_costs_not_found', 'Weg.'))
    expect((await confirmCost(5, ask, {}, { confirm: gone, confirmMany: vi.fn() })).kind).toBe('stale')

    const other = vi.fn().mockRejectedValueOnce(new ApiError(409, 'hw_costs_negative_total', 'Onder 0.'))
    expect((await confirmCost(5, ask, {}, { confirm: other, confirmMany: vi.fn() })).kind).toBe('error')
  })

  it('een herhaalde 409 na een keuze geeft een fout in plaats van een lus', async () => {
    const confirm = vi.fn().mockRejectedValue(duplicate409())
    const outcome = await confirmCost(5, askSingle(true, 'add'), {}, { confirm, confirmMany: vi.fn() })
    expect(outcome.kind).toBe('error')
    expect(confirm).toHaveBeenCalledTimes(2)
  })
})

/* ------------------------------------------------------------------------- */

const ok = (id: number): CostBulkResult => ({ id, result: 'confirmed', item: saved(id).item, error: null })
const dup = (id: number): CostBulkResult => ({ id, result: 'duplicate', item: null, error: { code: 'hw_costs_possible_duplicate', message: 'Dubbel', data: { matches: [{ id: 99, gross_cents: 500 }] } } })
const conflict = (id: number, category: string, add: number, replace: number): CostBulkResult => ({
  id,
  result: 'conflict',
  item: null,
  error: {
    code: 'hw_costs_manual_leading',
    message: 'Handmatig',
    data: { week_key: WEEK, category, existing: { amount_cents: 10000 }, items: { confirmed_cents: 0, count: 0 }, result: { add_cents: add, replace_cents: replace } },
  },
})
const failed = (id: number, code: string, result: CostBulkResult['result'] = 'error'): CostBulkResult => ({ id, result, item: null, error: { code, message: code, data: {} } })
const response = (...results: CostBulkResult[]): CostBulkResponse => ({ results, weeks: [costWeek({ week_key: WEEK, categories: {} })] })

describe('confirmCostsInBulk (groep)', () => {
  it('eerst dubbele posten per post, dan opnieuw met allow_duplicate_ids, dan één keuze per week en kostensoort met de nieuwste bedragen', async () => {
    const requests: CostBulkRequest[] = []
    const confirmMany = vi.fn(async (request: CostBulkRequest) => {
      requests.push(request)
      if (requests.length === 1) return response(ok(1), dup(2), dup(3), conflict(4, 'huurkosten', 12000, 2000), failed(5, 'hw_costs_not_found'), failed(6, 'hw_costs_busy', 'busy'))
      if (requests.length === 2) return response(conflict(2, 'huurkosten', 12500, 2500), conflict(4, 'huurkosten', 12500, 2500))
      return response(ok(2), ok(4))
    })
    const asked: string[] = []
    const ask: BulkAsk = {
      duplicate: async (id, matches) => {
        asked.push(`duplicate:${id}:${matches[0]?.id}`)
        return id === 2 // 2 toch bevestigen, 3 overslaan
      },
      resolution: async (group) => {
        asked.push(`resolution:${group.key}:${group.ids.join(',')}:${group.info.add_cents}`)
        return 'add'
      },
    }

    const summary = await confirmCostsInBulk([1, 2, 3, 4, 5, 6], ask, { confirm: vi.fn(), confirmMany })

    expect(requests).toEqual([
      { ids: [1, 2, 3, 4, 5, 6], allowDuplicateIds: [], resolutions: {} },
      { ids: [2, 4], allowDuplicateIds: [2], resolutions: {} },
      { ids: [2, 4], allowDuplicateIds: [2], resolutions: { [`${WEEK}|huurkosten`]: 'add' } },
    ])
    // Dubbele posten eerst; de keuze per week één keer, met de bedragen uit het tweede antwoord (12500, niet 12000).
    expect(asked).toEqual(['duplicate:2:99', 'duplicate:3:99', `resolution:${WEEK}|huurkosten:2,4:12500`])
    expect(summary.confirmed.sort()).toEqual([1, 2, 4])
    expect(summary.skipped).toEqual([3])
    expect(summary.failed.map((f) => [f.id, f.code])).toEqual([
      [5, 'hw_costs_not_found'],
      [6, 'hw_costs_busy'],
    ])
    expect(summary.weeks.map((w) => w.week_key)).toEqual([WEEK])
  })

  it('zonder dubbele posten meteen de keuze per kostensoort; overslaan slaat alle posten van die groep over', async () => {
    const confirmMany = vi.fn()
      .mockResolvedValueOnce(response(conflict(1, 'huurkosten', 1, 1), conflict(2, 'huurkosten', 1, 1), conflict(3, 'inkoopkosten', 1, 1)))
      .mockResolvedValueOnce(response(ok(3)))
    const resolution = vi.fn(async (group: { key: string }) => (group.key.endsWith('inkoopkosten') ? ('replace' as const) : null))

    const summary = await confirmCostsInBulk([1, 2, 3], { duplicate: vi.fn(), resolution }, { confirm: vi.fn(), confirmMany })

    expect(resolution).toHaveBeenCalledTimes(2)
    expect(confirmMany.mock.calls[1][0]).toEqual({ ids: [3], allowDuplicateIds: [], resolutions: { [`${WEEK}|inkoopkosten`]: 'replace' } })
    expect(summary).toMatchObject({ confirmed: [3], skipped: [1, 2], failed: [] })
  })

  it('stuurt hooguit 100 posten per verzoek', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => i + 1)
    const confirmMany = vi.fn(async (request: CostBulkRequest) => response(...request.ids.map(ok)))
    const summary = await confirmCostsInBulk(ids, { duplicate: vi.fn(), resolution: vi.fn() }, { confirm: vi.fn(), confirmMany })
    expect(confirmMany.mock.calls.map((c) => c[0].ids.length)).toEqual([100, 50])
    expect(summary.confirmed).toHaveLength(150)
  })

  it('een mislukt verzoek wordt niet herhaald', async () => {
    const confirmMany = vi.fn().mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding.'))
    const summary = await confirmCostsInBulk([1, 2], { duplicate: vi.fn(), resolution: vi.fn() }, { confirm: vi.fn(), confirmMany })
    expect(confirmMany).toHaveBeenCalledTimes(1)
    expect(summary.failed.map((f) => f.code)).toEqual(['network_error', 'network_error'])
  })

  it('een conflict dat na de keuze terugkomt telt als mislukt (geen lus)', async () => {
    const confirmMany = vi.fn().mockResolvedValue(response(conflict(1, 'huurkosten', 1, 1)))
    const summary = await confirmCostsInBulk([1], { duplicate: vi.fn(), resolution: async () => 'add' }, { confirm: vi.fn(), confirmMany })
    expect(confirmMany).toHaveBeenCalledTimes(2)
    expect(summary.failed.map((f) => f.code)).toEqual(['hw_costs_manual_leading'])
  })
})
