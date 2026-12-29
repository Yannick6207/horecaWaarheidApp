import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { costItem, costsApi, costWeek, type CostItem, type CostsOverview, type CostSaved } from '../api/costs'
import { ApiError } from '../api/http'
import { formatCents } from '../lib/format'
import { resetCostsStore } from '../lib/costsStore'
import { getPlatform } from '../platform'
import { CostsPage } from './CostsPage'

vi.mock('../api/costs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/costs')>()),
  costsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), confirm: vi.fn(), reject: vi.fn(), reopen: vi.fn(), remove: vi.fn(), confirmMany: vi.fn() },
}))
vi.mock('../auth/authContext', async () => {
  const { me } = await import('../test/helpers')
  return { useAuth: () => ({ user: me }) }
})
vi.mock('../native/openExternal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/openExternal')>()),
  openExternal: vi.fn(),
}))
vi.mock('../platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform')>()),
  getPlatform: vi.fn(() => 'web'),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(costsApi)
const WEEK = '2026-W53'

function item(id: number, extra: Record<string, unknown> = {}): CostItem {
  return costItem({
    id,
    category: 'inkoopkosten',
    status: 'pending',
    source: 'manual',
    supplier: `Leverancier ${id}`,
    document_number: '',
    description: '',
    cost_date: '2026-12-28',
    week_key: WEEK,
    net_cents: 10000,
    vat_cents: 900,
    gross_cents: 10900,
    review_flags: {},
    counts: false,
    can_edit: true,
    can_delete: true,
    ...extra,
  })
}

function week(categories: Record<string, Record<string, unknown>> = {}) {
  const base = { leading: 'items', base_cents: 0, items_cents: 0, confirmed_count: 0, pending_count: 0, week_cents: 0, changed_by_hand: false }
  return costWeek({
    week_key: WEEK,
    categories: Object.fromEntries(['inkoopkosten', 'personeelskosten', 'huurkosten', 'overige_kosten'].map((c) => [c, { ...base, ...(categories[c] ?? {}) }])),
  })
}

function overview(extra: Partial<CostsOverview> = {}): CostsOverview {
  return { items: [item(1)], pending_count: 1, total: 1, page: 1, per_page: 50, pages: 1, weeks: [week()], can_write: true, today: '2026-12-28', ...extra }
}

function saved(target: CostItem, extra: Record<string, unknown> = {}): CostSaved {
  return { item: { ...target, status: 'confirmed', counts: true, ...extra } as CostItem, week: week({ [target.category]: { week_cents: 90000 } }), warnings: [] }
}

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s+/g, ' ')
const euro = (cents: number) => formatCents(cents).replace(/\s+/g, ' ')

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount(path = '/kosten') {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <CostsPage />
      </MemoryRouter>,
    )
  })
  await flush()
}

function findButton(label: string, scope: ParentNode = container): HTMLButtonElement | undefined {
  return Array.from(scope.querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === label)
}

function button(label: string, scope: ParentNode = document.body): HTMLButtonElement {
  const found = findButton(label, scope)
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${document.body.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

const field = (name: string) => container.querySelector<HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement>(`[name="${name}"]`)!

async function type(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

const dialog = () => document.querySelector<HTMLElement>('.dialog')

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.list.mockResolvedValue(overview())
  resetCostsStore()
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('CostsPage: lijst', () => {
  it('toont tabs met het aantal, en per post leverancier, kostensoort, datum, week en bedragen', async () => {
    api.list.mockResolvedValue(overview({ pending_count: 4, items: [item(1, { description: 'Groente' })] }))
    await mount()

    expect(api.list).toHaveBeenCalledWith({ status: 'pending', week_key: undefined, page: 1 }, expect.any(AbortSignal))
    const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map((t) => t.textContent)
    expect(tabs).toEqual(['Te bevestigen4', 'Bevestigd', 'Geweigerd'])
    expect(text()).toContain('Leverancier 1')
    expect(text()).toContain('Groente')
    expect(text()).toContain('Inkoopkosten · 28 december 2026 · week 53 (2026)')
    expect(text()).toContain(`${euro(10000)} excl. btw`)
    expect(text()).toContain(euro(10900))

    await click(button('Bevestigd'))
    expect(api.list).toHaveBeenLastCalledWith({ status: 'confirmed', week_key: undefined, page: 1 }, expect.any(AbortSignal))
  })

  it('pagineert', async () => {
    api.list.mockResolvedValue(overview({ pages: 3, total: 120 }))
    await mount()
    expect(text()).toContain('Pagina 1 van 3')
    api.list.mockResolvedValue(overview({ page: 2, pages: 3, total: 120 }))
    await click(button('Volgende'))
    expect(api.list).toHaveBeenLastCalledWith({ status: 'pending', week_key: undefined, page: 2 }, expect.any(AbortSignal))
    expect(text()).toContain('Pagina 2 van 3')
  })

  it('lege lijst en foutstatus met opnieuw proberen', async () => {
    api.list.mockResolvedValueOnce(overview({ items: [], pending_count: 0, total: 0 }))
    await mount()
    expect(text()).toContain('Er zijn geen kosten om te bevestigen.')
    act(() => root.unmount())
    container.remove()

    api.list.mockRejectedValueOnce(new ApiError(500, 'http_500', 'Serverfout.'))
    await mount()
    expect(text()).toContain('Serverfout.')
    await click(button('Opnieuw proberen'))
    expect(text()).toContain('Leverancier 1')
  })

  it('waarschuwing voor een mogelijk dubbele post alleen bij pending; "telt niet mee" bij counts=false', async () => {
    api.list.mockResolvedValue(
      overview({
        items: [
          item(1, { review_flags: { possible_duplicate: true } }),
          item(2, { status: 'confirmed', counts: false, review_flags: { possible_duplicate: true } }),
          item(3, { status: 'confirmed', counts: true }),
        ],
      }),
    )
    await mount()

    const rows = Array.from(container.querySelectorAll('.cost-item'))
    expect(rows[0].textContent).toContain('lijkt op een post die al bestaat')
    expect(rows[1].textContent).not.toContain('lijkt op een post die al bestaat')
    expect(rows[1].textContent).toContain('Telt niet mee, handmatig weekbedrag is leidend')
    expect(rows[2].textContent).not.toContain('Telt niet mee')
  })

  it('acties per status; wijzigen alleen bij can_edit, verwijderen alleen bij can_delete', async () => {
    api.list.mockResolvedValue(
      overview({
        items: [
          item(1),
          item(2, { status: 'confirmed', can_edit: false }),
          item(3, { status: 'rejected', can_edit: false, can_delete: false, source: 'receipt' }),
          item(4, { can_edit: false, can_delete: false }),
        ],
      }),
    )
    await mount()

    const labels = Array.from(container.querySelectorAll('.cost-item')).map((row) => Array.from(row.querySelectorAll('.button-row button')).map((b) => b.textContent))
    expect(labels).toEqual([
      ['Bevestigen', 'Wijzigen', 'Weigeren', 'Verwijderen'],
      ['Heropenen', 'Weigeren', 'Verwijderen'],
      ['Heropenen'],
      ['Bevestigen', 'Weigeren'],
    ])
    expect(container.querySelectorAll('.cost-item')[2].textContent).toContain('Van een bon')
  })

  it('met can_write: knop Bon scannen naar /kosten/bon', async () => {
    await mount()
    expect(container.querySelector('a[href="/kosten/bon"]')?.textContent).toBe('Bon scannen')
  })

  it('can_write=false: alles alleen-lezen met de upgrade-melding', async () => {
    api.list.mockResolvedValue(overview({ can_write: false, items: [item(1), item(2, { status: 'confirmed' })] }))
    await mount()

    expect(text()).toContain('kan met een abonnement met volledige financiële invoer')
    expect(findButton('Bekijk abonnementen op de website')).toBeDefined()
    expect(findButton('Kost toevoegen')).toBeUndefined()
    expect(container.querySelector('a[href="/kosten/bon"]')).toBeNull()
    expect(container.querySelectorAll('.cost-item .button-row')).toHaveLength(0)
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0)
  })

  it('can_write=false op Android: vaste melding zonder knop', async () => {
    vi.mocked(getPlatform).mockReturnValue('capacitor-android')
    api.list.mockResolvedValue(overview({ can_write: false }))
    await mount()
    expect(text()).toContain('Dit zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(findButton('Bekijk abonnementen op de website')).toBeUndefined()
  })
})

describe('CostsPage: week', () => {
  it('toont per kostensoort het weekbedrag, met handmatige correctie (negatief) of handmatig deel en de som van de posten', async () => {
    api.list.mockResolvedValue(overview())
    await mount()
    expect(container.querySelector('#cost-week-title')).toBeNull()

    api.list.mockResolvedValue(
      overview({
        weeks: [
          week({
            inkoopkosten: { base_cents: -2000, items_cents: 30000, confirmed_count: 2, week_cents: 28000 },
            huurkosten: { base_cents: 30000, items_cents: 60000, confirmed_count: 1, week_cents: 90000 },
            personeelskosten: { leading: 'manual', base_cents: 500, items_cents: 4000, confirmed_count: 1, week_cents: 70000 },
          }),
        ],
      }),
    )
    await click(button('week 53 (2026)'))

    expect(api.list).toHaveBeenLastCalledWith({ status: 'pending', week_key: WEEK, page: 1 }, expect.any(AbortSignal))
    const rows = Array.from(container.querySelectorAll('section[aria-labelledby="cost-week-title"] .list-row')).map((r) => (r.textContent ?? '').replace(/\s+/g, ' '))
    expect(rows[0]).toContain('Inkoopkosten')
    expect(rows[0]).toContain(`Handmatige correctie: ${euro(-2000)}`)
    expect(rows[0]).toContain(`Som van de posten: ${euro(30000)} (2 bevestigd)`)
    expect(rows[0]).toContain(euro(28000))
    expect(rows[1]).toContain('Handmatig weekbedrag is leidend')
    expect(rows[1]).not.toContain('Handmatig deel')
    expect(rows[1]).toContain(`Posten (tellen niet mee): ${euro(4000)}`)
    expect(rows[2]).toContain(`Handmatig deel: ${euro(30000)}`)
    expect(rows[3]).not.toContain('Handmatig')

    await click(button('Alle weken'))
    expect(api.list).toHaveBeenLastCalledWith({ status: 'pending', week_key: undefined, page: 1 }, expect.any(AbortSignal))
  })

  it('kiest een week via een datum (ISO-week)', async () => {
    await mount()
    await type(field('week'), '2027-01-02')
    await flush()
    expect(api.list).toHaveBeenLastCalledWith({ status: 'pending', week_key: '2026-W53', page: 1 }, expect.any(AbortSignal))
  })
})

describe('CostsPage: bevestigen', () => {
  it('beide 409 na elkaar: dubbele posten tonen, dan toevoegen/vervangen; de laatste poging stuurt beide', async () => {
    const target = item(1)
    api.confirm
      .mockRejectedValueOnce(
        new ApiError(409, 'hw_costs_possible_duplicate', 'Dubbel', {
          details: { matches: [{ id: 7, status: 'confirmed', supplier: 'Sligro', document_number: 'F-12', cost_date: '2026-12-27', gross_cents: 10900 }] },
        }),
      )
      .mockRejectedValueOnce(
        new ApiError(409, 'hw_costs_manual_leading', 'Handmatig', {
          details: { week_key: WEEK, category: 'inkoopkosten', existing: { amount_cents: 80000 }, items: { confirmed_cents: 50000, count: 1 }, result: { add_cents: 90000, replace_cents: 60000 } },
        }),
      )
      .mockResolvedValueOnce(saved(target))
    const changed = vi.fn()
    window.addEventListener('hw:financial-changed', changed)
    await mount()
    const loads = api.list.mock.calls.length

    await click(button('Bevestigen'))
    expect(dialog()?.textContent).toContain('Mogelijk dubbele post')
    expect(dialog()?.textContent).toContain('Sligro · F-12')
    await click(button('Toch bevestigen'))

    const text2 = (dialog()?.textContent ?? '').replace(/\s+/g, ' ')
    expect(text2).toContain(`nu ${euro(80000)}`)
    expect(findButton(`Toevoegen, wordt ${euro(90000)}`, dialog()!)).toBeDefined()
    expect(findButton(`Vervangen, wordt ${euro(60000)}`, dialog()!)).toBeDefined()
    await click(button(`Toevoegen, wordt ${euro(90000)}`))

    expect(api.confirm.mock.calls.map((c) => c.slice(0, 2))).toEqual([
      [1, {}],
      [1, { allowDuplicate: true }],
      [1, { allowDuplicate: true, resolve: 'add' }],
    ])
    expect(dialog()).toBeNull()
    expect(text()).toContain('is bevestigd')
    expect(api.list.mock.calls.length).toBe(loads + 1)
    expect(changed).toHaveBeenCalledTimes(1)
    window.removeEventListener('hw:financial-changed', changed)
  })

  it('annuleren bij de dubbele post bevestigt niets', async () => {
    api.confirm.mockRejectedValueOnce(new ApiError(409, 'hw_costs_possible_duplicate', 'Dubbel', { details: { matches: [] } }))
    await mount()
    await click(button('Bevestigen'))
    await click(button('Annuleren', dialog()!))
    expect(api.confirm).toHaveBeenCalledTimes(1)
    expect(dialog()).toBeNull()
  })

  it('hw_costs_busy: melding met opnieuw proberen, met dezelfde keuzes', async () => {
    api.confirm.mockRejectedValueOnce(new ApiError(409, 'hw_costs_busy', 'Bezet')).mockResolvedValueOnce(saved(item(1)))
    await mount()
    await click(button('Bevestigen'))
    expect(dialog()?.textContent).toContain('Deze week wordt net bijgewerkt')
    await click(button('Opnieuw proberen'))
    expect(api.confirm).toHaveBeenCalledTimes(2)
    expect(text()).toContain('is bevestigd')
  })

  it('hw_costs_invalid_state en hw_costs_not_found: melding en de lijst ververst', async () => {
    api.confirm.mockRejectedValueOnce(new ApiError(409, 'hw_costs_invalid_state', 'Deze actie past niet bij de status van de post.'))
    api.reject.mockRejectedValueOnce(new ApiError(404, 'hw_costs_not_found', 'Deze kostenpost bestaat niet.'))
    await mount()
    const loads = api.list.mock.calls.length

    await click(button('Bevestigen'))
    expect(text()).toContain('Deze actie past niet bij de status van de post.')
    expect(api.list.mock.calls.length).toBe(loads + 1)

    await click(button('Weigeren'))
    expect(text()).toContain('Deze kostenpost bestaat niet.')
    expect(api.list.mock.calls.length).toBe(loads + 2)
  })

  it('dubbel klikken op Bevestigen stuurt één verzoek', async () => {
    let resolve: (value: CostSaved) => void = () => undefined
    api.confirm.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    const confirm = button('Bevestigen')
    await act(async () => {
      confirm.click()
      confirm.click()
    })
    expect(api.confirm).toHaveBeenCalledTimes(1)
    await act(async () => resolve(saved(item(1))))
    await flush()
  })

  it('verwijderen vraagt eerst om bevestiging', async () => {
    api.remove.mockResolvedValueOnce(undefined)
    await mount()
    await click(button('Verwijderen'))
    expect(dialog()?.textContent).toContain('Post verwijderen?')
    expect(api.remove).not.toHaveBeenCalled()
    await click(button('Post behouden'))
    expect(api.remove).not.toHaveBeenCalled()

    await click(button('Verwijderen'))
    await click(button('Post verwijderen'))
    expect(api.remove).toHaveBeenCalledWith(1)
    expect(text()).toContain('is verwijderd')
  })
})

describe('CostsPage: groepsbevestiging', () => {
  it('dubbele posten per post, dan één keuze per week en kostensoort, dan een samenvatting', async () => {
    api.list.mockResolvedValue(overview({ items: [item(1), item(2), item(3)], pending_count: 3 }))
    const conflict = (id: number, add: number) => ({
      id,
      result: 'conflict' as const,
      item: null,
      error: { code: 'hw_costs_manual_leading', message: 'Handmatig', data: { week_key: WEEK, category: 'inkoopkosten', existing: { amount_cents: 5000 }, items: { confirmed_cents: 0, count: 0 }, result: { add_cents: add, replace_cents: 20000 } } },
    })
    api.confirmMany
      .mockResolvedValueOnce({
        results: [
          { id: 1, result: 'duplicate', item: null, error: { code: 'hw_costs_possible_duplicate', message: 'Dubbel', data: { matches: [{ id: 9, supplier: 'Bidfood', cost_date: '2026-12-27', gross_cents: 10900, status: 'pending' }] } } },
          conflict(2, 15000),
          { id: 3, result: 'busy', item: null, error: { code: 'hw_costs_busy', message: 'Bezet', data: {} } },
        ],
        weeks: [],
      })
      .mockResolvedValueOnce({ results: [conflict(1, 25000), conflict(2, 25000)], weeks: [] })
      .mockResolvedValueOnce({ results: [{ id: 1, result: 'confirmed', item: item(1, { status: 'confirmed' }), error: null }, { id: 2, result: 'confirmed', item: item(2, { status: 'confirmed' }), error: null }], weeks: [] })
    await mount()

    await click(container.querySelector<HTMLInputElement>('.cost-bulk input[type="checkbox"]')!)
    await click(button('3 bevestigen'))

    expect(dialog()?.textContent).toContain('Bidfood')
    await click(button('Toch bevestigen'))
    // De bedragen uit het nieuwste antwoord.
    expect(findButton(`Toevoegen, wordt ${euro(25000)}`, dialog()!)).toBeDefined()
    expect(dialog()?.textContent).toContain('Je bevestigt hier 2 posten.')
    await click(button(`Vervangen, wordt ${euro(20000)}`))

    expect(api.confirmMany.mock.calls.map((c) => c[0])).toEqual([
      { ids: [1, 2, 3], allowDuplicateIds: [], resolutions: {} },
      { ids: [1, 2], allowDuplicateIds: [1], resolutions: {} },
      { ids: [1, 2], allowDuplicateIds: [1], resolutions: { [`${WEEK}|inkoopkosten`]: 'replace' } },
    ])
    const summary = (dialog()?.textContent ?? '').replace(/\s+/g, ' ')
    expect(summary).toContain('Groepsbevestiging klaar')
    expect(summary).toContain('Bevestigd2')
    expect(summary).toContain('Overgeslagen0')
    expect(summary).toContain('Mislukt1')
    expect(summary).toContain('Leverancier 3')
    expect(summary).toContain('Deze week werd net bijgewerkt')
  })
})

describe('CostsPage: formulier', () => {
  async function openForm() {
    await mount()
    await click(button('Kost toevoegen'))
    await type(field('category'), 'huurkosten')
  }

  it('zet 1.234,56 om naar hele centen, de btw-knoppen vullen de btw en het totaal staat er direct', async () => {
    api.create.mockResolvedValueOnce(saved(item(5)))
    await openForm()
    expect(field('cost_date').value).toBe('2026-12-28')
    expect(field('cost_date').max).toBe('2026-12-28')

    await type(field('net'), '1.234,56')
    await click(button('21%'))
    expect(field('vat').value).toBe('259,26')
    expect(text()).toContain(`Totaal incl. btw${euro(149382)}`)

    // Bedrag aanpassen rekent de gekozen btw opnieuw; zelf aanpassen mag.
    await type(field('net'), '100')
    expect(field('vat').value).toBe('21,00')
    await type(field('vat'), '20,99')
    expect(text()).toContain(euro(12099))
    await type(field('supplier'), 'Verhuurder')

    await click(button('Toevoegen'))
    expect(api.create).toHaveBeenCalledWith(
      { category: 'huurkosten', cost_date: '2026-12-28', net_cents: 10000, vat_cents: 2099, supplier: 'Verhuurder', document_number: '', description: '' },
      expect.any(AbortSignal),
    )
    expect(text()).toContain('staat bij Te bevestigen')
  })

  it('weigert onduidelijke invoer zonder te versturen', async () => {
    await openForm()
    await type(field('net'), '1.234')
    await click(button('Toevoegen'))
    expect(text()).toContain('Bedoel je 1234 of 1,234?')
    expect(text()).toContain('Vul het btw-bedrag in, of kies 0%, 9% of 21%.')
    expect(api.create).not.toHaveBeenCalled()
  })

  it('toont data.fields bij het juiste veld', async () => {
    api.create.mockRejectedValueOnce(
      new ApiError(400, 'hw_costs_invalid', 'Controleer de gemarkeerde velden.', { fields: { cost_date: 'De datum mag niet ouder zijn dan vijf jaar.', net_cents: 'Te hoog.', supplier: 'Te lang.' } }),
    )
    await openForm()
    await type(field('net'), '12,50')
    await click(button('0%'))
    await click(button('Toevoegen'))

    const errorOf = (name: string) => field(name).closest('.field')?.querySelector('.field-error')?.textContent
    expect(errorOf('cost_date')).toBe('De datum mag niet ouder zijn dan vijf jaar.')
    expect(errorOf('net')).toBe('Te hoog.')
    expect(errorOf('supplier')).toBe('Te lang.')
  })

  it('dubbel klikken stuurt één POST', async () => {
    let resolve: (value: CostSaved) => void = () => undefined
    api.create.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await openForm()
    await type(field('net'), '12,50')
    await click(button('9%'))
    const submit = button('Toevoegen')
    await act(async () => {
      submit.click()
      submit.click()
    })
    expect(api.create).toHaveBeenCalledTimes(1)
    expect(button('Opslaan…').disabled).toBe(true)
    await act(async () => resolve(saved(item(5))))
    await flush()
  })

  it('geen antwoord: POST /costs niet herhalen, wel de lijst verversen', async () => {
    api.create.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
    await openForm()
    await type(field('net'), '12,50')
    await click(button('21%'))
    const loads = api.list.mock.calls.length
    await click(button('Toevoegen'))

    expect(api.create).toHaveBeenCalledTimes(1)
    expect(api.list.mock.calls.length).toBe(loads + 1)
    expect(text()).toContain('controleer of de post erin staat voordat je opnieuw opslaat')
  })

  it('wijzigen vult het formulier met de post en stuurt naar POST /costs/{id}', async () => {
    api.list.mockResolvedValue(overview({ items: [item(1, { net_cents: 123456, vat_cents: 25926, gross_cents: 149382, document_number: 'F-1' })] }))
    api.update.mockResolvedValueOnce({ item: item(1), week: week(), warnings: [] })
    await mount()
    await click(button('Wijzigen'))

    expect(field('net').value).toBe('1234,56')
    expect(field('vat').value).toBe('259,26')
    expect(button('21%').getAttribute('aria-pressed')).toBe('true')
    expect(field('document_number').value).toBe('F-1')
    await type(field('description'), 'Wekelijkse levering')
    await click(button('Wijziging opslaan'))

    expect(api.update).toHaveBeenCalledWith(1, expect.objectContaining({ net_cents: 123456, vat_cents: 25926, description: 'Wekelijkse levering' }), expect.any(AbortSignal))
    expect(text()).toContain('is gewijzigd')
  })
})

describe('CostsPage: vaste kosten uit contracten', () => {
  it('"Contract · naam" met link, "Contract (verwijderd)" en "Automatisch bevestigd"', async () => {
    api.list.mockResolvedValue(
      overview({
        items: [
          item(1, { source: 'contract', status: 'confirmed', counts: true, review_flags: { auto_confirmed: true }, contract: { id: 12, name: 'Huur pand' } }),
          item(2, { source: 'contract', status: 'confirmed', counts: true, review_flags: [], contract: { id: 13, name: null } }),
        ],
      }),
    )
    await mount()
    const rows = container.querySelectorAll('.cost-item')
    expect(rows[0].textContent).toContain('Contract · Huur pand')
    expect(rows[0].querySelector('a[href="/contracten/12"]')?.textContent).toBe('Huur pand')
    expect(rows[0].textContent).toContain('Automatisch bevestigd')
    expect(rows[1].textContent).toContain('Contract (verwijderd)')
    expect(rows[1].querySelector('a[href="/contracten/13"]')).toBeNull()
    // review_flags=[] : geen vlaggen.
    expect(rows[1].textContent).not.toContain('Automatisch bevestigd')
  })

  it('niet-blokkerende waarschuwingen bij pending posten: cost_overlap en contract_overlap', async () => {
    api.list.mockResolvedValue(
      overview({
        items: [
          item(1, { source: 'contract', review_flags: { cost_overlap: true }, contract: { id: 12, name: 'Huur pand' } }),
          item(2, { review_flags: { contract_overlap: [12] } }),
        ],
      }),
    )
    await mount()
    const rows = container.querySelectorAll('.cost-item')
    expect(rows[0].textContent).toContain('Er staat al een losse kostenpost van deze leverancier in deze week.')
    expect(rows[1].textContent).toContain('Deze kosten tellen mogelijk al mee via een contract')
    expect(rows[1].querySelector('.alert a[href="/contracten/12"]')).not.toBeNull()
    // Niet blokkerend: bevestigen kan gewoon.
    expect(findButton('Bevestigen', rows[1])).toBeTruthy()
  })

  it('waarschuwing direct na invoeren (warnings van POST /costs)', async () => {
    api.create.mockResolvedValueOnce({
      ...saved(item(5)),
      item: item(5, { supplier: 'Vastgoed BV' }),
      warnings: [{ code: 'contract_overlap', contract_id: 12, contract_name: 'Huur pand', message: 'Deze kosten tellen mogelijk al mee via het contract Huur pand.' }],
    })
    await mount()
    await click(button('Kost toevoegen'))
    await type(field('category') as unknown as HTMLSelectElement, 'huurkosten')
    await type(field('net'), '100')
    await click(button('21%'))
    await click(button('Toevoegen'))
    const notice = container.querySelector('.alert-warning')!
    expect(notice.textContent).toContain('Vastgoed BV staat bij Te bevestigen. Deze kosten tellen mogelijk al mee via het contract Huur pand.')
    expect(notice.querySelector('a[href="/contracten/12"]')?.textContent).toBe('Contract Huur pand')
  })

  it('?week= en ?status= uit de link vanaf een contract', async () => {
    await mount('/kosten?week=2026-W51&status=confirmed')
    expect(api.list).toHaveBeenCalledWith({ status: 'confirmed', week_key: '2026-W51', page: 1 }, expect.any(AbortSignal))
  })
})
