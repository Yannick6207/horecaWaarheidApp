import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contractCosts, contractCostsApi, type ContractCosts as ContractCostsData } from '../api/contractCosts'
import { ApiError } from '../api/http'
import { costsChangedElsewhere } from '../lib/costsStore'
import { formatCents } from '../lib/format'
import { getPlatform } from '../platform'
import { ContractCostsSection } from './ContractCosts'

vi.mock('../api/contractCosts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/contractCosts')>()),
  contractCostsApi: { get: vi.fn(), update: vi.fn(), addAmount: vi.fn(), deleteAmount: vi.fn(), running: vi.fn(), details: vi.fn() },
}))
vi.mock('../lib/contractCosts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/contractCosts')>()),
  DRY_RUN_DELAY_MS: 5,
}))
vi.mock('../lib/costsStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/costsStore')>()),
  costsChangedElsewhere: vi.fn(),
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

const api = vi.mocked(contractCostsApi)
const ID = 12

const week = (gross: number, extra: Record<string, unknown> = {}) => ({ week_key: '2026-W53', net_cents: Math.round(gross / 1.21), vat_cents: gross - Math.round(gross / 1.21), gross_cents: gross, cost_date: '2026-12-28', days: 7, partial: false, ...extra })

const AMOUNT = { valid_from: '2026-12-01', period: 'month', net_cents: 200000, vat_cents: 42000 }

function costItemRaw(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    category: 'huurkosten',
    status: 'confirmed',
    source: 'contract',
    source_ref: `contract:${ID}:2026-W53`,
    supplier: 'Vastgoed BV',
    document_number: '',
    description: 'Huur pand · week 53 (2026)',
    cost_date: '2026-12-28',
    week_key: '2026-W53',
    net_cents: 46154,
    vat_cents: 9692,
    gross_cents: 55846,
    review_flags: [],
    counts: null,
    can_edit: false,
    can_delete: false,
    contract: { id: ID, name: 'Huur pand' },
    ...extra,
  }
}

function data(extra: Record<string, unknown> = {}, costs: Record<string, unknown> = {}): ContractCostsData {
  return contractCosts({
    contract_id: ID,
    contract_type: 'Huur',
    supported: true,
    can_write: true,
    categories: ['inkoopkosten', 'huurkosten', 'overige_kosten'],
    default_category: 'huurkosten',
    periods: ['week', '4weeks', 'month', 'quarter', 'year'],
    contract_end_date: null,
    needs_running_check: false,
    today: '2026-12-28',
    costs: { enabled: false, auto_confirm: true, category: '', supplier: 'Vastgoed BV', start_date: null, stop_date: null, enabled_from: null, amounts: [], week: null, last_error: null, ...costs },
    items: [],
    ...extra,
  })
}

const enabled = (extra: Record<string, unknown> = {}, costs: Record<string, unknown> = {}) =>
  data({ items: [costItemRaw(1, { review_flags: { auto_confirmed: true } })], ...extra }, { enabled: true, category: 'huurkosten', start_date: '2026-12-01', enabled_from: '2026-12-28', amounts: [AMOUNT], week: week(55846), ...costs })

let container: HTMLDivElement
let root: Root
const onChanged = vi.fn()

const text = () => (container.textContent ?? '').replace(/\s+/g, ' ')
const euro = (cents: number) => formatCents(cents).replace(/\s+/g, ' ')

function CostsStub() {
  const location = useLocation()
  return <p>Kosten: {location.search}</p>
}

async function flush(ms = 0) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/contracten/12']}>
        <Routes>
          <Route path="/contracten/:id" element={<ContractCostsSection contractId={ID} reloadKey={0} onChanged={onChanged} />} />
          <Route path="/kosten" element={<CostsStub />} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string, scope: ParentNode = container): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find((b) => b.textContent?.includes(label))
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${scope.textContent}`)
  return found
}

const field = <T extends Element = HTMLInputElement>(name: string) => {
  const found = container.querySelector<T & Element>(`[name="${name}"]`)
  if (!found) throw new Error(`Veld ${name} ontbreekt`)
  return found as unknown as T
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

async function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

/** Wacht tot de dry run (vertraging 5 ms in deze test) klaar is. */
const settle = () => flush(30)

const dialog = () => document.querySelector<HTMLElement>('.dialog')

const VAT_BUTTONS = ['0%', '9%', '21%']

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  vi.mocked(costsChangedElsewhere).mockReset()
  onChanged.mockReset()
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ContractCostsSection: aanzetten', () => {
  it('voorstel uit default_category, automatisch bevestigen aan met uitleg, weekbedrag via dry_run en automatisch bevestigd', async () => {
    api.get.mockResolvedValue(data())
    api.update.mockImplementation(async (_id, input, options) =>
      options?.dryRun ? data({ dry_run: true }, { amounts: [AMOUNT], week: week(55846) }) : enabled({}, { supplier: input.supplier }),
    )
    await mount()
    await click(button('Meetellen als vaste kosten'))

    expect(field<HTMLSelectElement>('category').value).toBe('huurkosten')
    expect(field('supplier').value).toBe('Vastgoed BV')
    expect(field('auto_confirm').checked).toBe(true)
    expect(text()).toContain('Elke week komt er een kostenpost bij die meteen meetelt.')
    expect(button('21%').getAttribute('aria-pressed')).toBe('true')

    await type(field('net'), '2000')
    await settle()
    // Leverancier ingevuld: de dry run doet dezelfde controles als het echte aanzetten.
    expect(api.update).toHaveBeenCalledWith(
      ID,
      { category: 'huurkosten', stop_date: '', amount: { valid_from: '2026-12-28', period: 'month', net_cents: 200000, vat_cents: 42000 }, enabled: true, supplier: 'Vastgoed BV' },
      expect.objectContaining({ dryRun: true }),
    )
    // Het weekbedrag komt van de server, niet uit een eigen berekening.
    expect(text()).toContain(`${euro(55846)} per week incl. btw`)

    await click(button('Aanzetten'))
    const real = api.update.mock.calls.find((call) => !call[2]?.dryRun)!
    expect(real[1]).toMatchObject({ enabled: true, auto_confirm: true, category: 'huurkosten', supplier: 'Vastgoed BV' })
    expect(text()).toContain('Dit contract telt nu mee als vaste kosten.')
    expect(text()).toContain('Automatisch bevestigd')
    // counts is null onder /contracts/{id}/costs: nooit "Telt niet mee".
    expect(text()).not.toContain('Telt niet mee')
    expect(costsChangedElsewhere).toHaveBeenCalledWith(7)
    expect(onChanged).toHaveBeenCalled()
  })

  it('pending na aanzetten: "Te bevestigen" met link naar /kosten en de zin bij cost_overlap', async () => {
    api.get.mockResolvedValue(data())
    api.update.mockImplementation(async (_id, _input, options) =>
      options?.dryRun
        ? data({}, { week: week(55846) })
        : enabled({ items: [costItemRaw(1, { status: 'pending', review_flags: { cost_overlap: true } })] }, { auto_confirm: true }),
    )
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), '2000')
    await click(button('Aanzetten'))

    const notice = container.querySelector('.alert-warning')!
    expect(notice.textContent).toContain('De kostenpost staat bij Te bevestigen.')
    expect(notice.textContent).toContain('Er staat al een losse kostenpost van deze leverancier in deze week.')
    const link = notice.querySelector('a')!
    expect(link.getAttribute('href')).toBe('/kosten?week=2026-W53')
    await click(link)
    expect(text()).toContain('Kosten: ?week=2026-W53')
  })

  it('negeert een verouderd dry_run-antwoord', async () => {
    api.get.mockResolvedValue(data())
    const slow = deferred<ContractCostsData>()
    api.update.mockImplementationOnce(() => slow.promise).mockImplementationOnce(async () => data({}, { week: week(11111) }))
    await mount()
    await click(button('Meetellen als vaste kosten'))

    await type(field('net'), '100')
    await settle()
    await type(field('net'), '200')
    await settle()
    expect(text()).toContain(euro(11111))

    // Het eerste (oudere) antwoord komt later binnen en wordt genegeerd.
    await act(async () => slow.resolve(data({}, { week: week(99999) })))
    await settle()
    expect(text()).toContain(euro(11111))
    expect(text()).not.toContain(euro(99999))
  })

  it('400 en 409 bij dry_run staan bij het veld, zonder dialoog', async () => {
    api.get.mockResolvedValue(data())
    api.update.mockRejectedValueOnce(new ApiError(400, 'hw_contract_costs_invalid', 'Kies een periode.', { fields: { period: 'Kies een periode: week, 4weeks, month, quarter of year.' } }))
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), '100')
    await settle()
    expect(field<HTMLSelectElement>('period').closest('.field')!.textContent).toContain('Kies een periode: week')
    expect(dialog()).toBeNull()

    api.update.mockRejectedValueOnce(
      new ApiError(409, 'hw_contract_costs_after_end', 'Er staat 1 kostenpost met dagen na de stopdatum.', { details: { stop_date: '2026-12-02', items: [{ id: 1, week_key: '2026-W49', partial: true }] } }),
    )
    await type(field('stop_date'), '2026-12-02')
    await settle()
    expect(field('stop_date').closest('.field')!.textContent).toContain('Er staat al 1 kostenpost met dagen na deze datum.')
    expect(dialog()).toBeNull()
  })

  it('leverancier verplicht en dubbel klikken verstuurt maar één keer', async () => {
    api.get.mockResolvedValue(data({}, { supplier: '' }))
    const pending = deferred<ContractCostsData>()
    api.update.mockImplementation((_id, _input, options) => (options?.dryRun ? Promise.resolve(data()) : pending.promise))
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), '2000')
    await click(button('Aanzetten'))
    expect(field('supplier').closest('.field')!.textContent).toContain('Vul de leverancier in.')
    expect(api.update.mock.calls.filter((call) => !call[2]?.dryRun)).toHaveLength(0)

    await type(field('supplier'), 'Energie BV')
    const submit = button('Aanzetten')
    await act(async () => {
      submit.click()
      submit.click()
    })
    expect(api.update.mock.calls.filter((call) => !call[2]?.dryRun)).toHaveLength(1)
    await act(async () => pending.resolve(enabled()))
    await flush()
  })

  it('data.fields van de server bij het juiste veld', async () => {
    api.get.mockResolvedValue(data())
    api.update.mockImplementation(async (_id, _input, options) => {
      if (options?.dryRun) return data()
      throw new ApiError(400, 'hw_contract_costs_invalid', 'De leverancier mag maximaal 190 tekens hebben.', { fields: { supplier: 'De leverancier mag maximaal 190 tekens hebben.' } })
    })
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), '2000')
    await click(button('Aanzetten'))
    expect(field('supplier').closest('.field')!.textContent).toContain('maximaal 190 tekens')
  })

  it('time-out of netwerkfout: gegevens verversen in plaats van opnieuw versturen', async () => {
    api.get.mockResolvedValueOnce(data()).mockResolvedValueOnce(enabled())
    api.update.mockImplementation(async (_id, _input, options) => {
      if (options?.dryRun) return data()
      throw new ApiError(0, 'network_error', 'Geen verbinding met de server.')
    })
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), '2000')
    await click(button('Aanzetten'))
    expect(api.update.mock.calls.filter((call) => !call[2]?.dryRun)).toHaveLength(1)
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(text()).toContain('Er kwam geen antwoord van de server.')
    expect(text()).toContain('Automatisch bevestigd')
  })
})

describe('ContractCostsSection: dry run en btw', () => {
  it('leverancier leeg: dry run zonder enabled; ingevuld: met enabled en leverancier', async () => {
    api.get.mockResolvedValue(data({}, { supplier: '' }))
    api.update.mockResolvedValue(data({}, { week: week(55846) }))
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), '2000')
    await settle()
    expect(api.update.mock.calls[0][1]).not.toHaveProperty('enabled')
    expect(api.update.mock.calls[0][1]).not.toHaveProperty('supplier')
    expect(text()).toContain(euro(55846))

    await type(field('supplier'), 'Energie BV')
    await settle()
    expect(api.update.mock.calls[api.update.mock.calls.length - 1][1]).toMatchObject({ enabled: true, supplier: 'Energie BV' })
  })

  it.each([
    ['10,05', 9, 90], // 90,45 -> 90
    ['0,50', 9, 5], // 4,5 -> 5 (half naar boven)
    ['1234,56', 21, 25926], // 25925,76 -> 25926
    ['99,99', 0, 0],
  ])('btw in hele centen: %s bij %i%% geeft %i cent', async (net, rate, vat) => {
    api.get.mockResolvedValue(data())
    api.update.mockResolvedValue(data())
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), net)
    await click(button(`${rate}%`))
    await settle()
    const amount = api.update.mock.calls[api.update.mock.calls.length - 1][1].amount!
    expect(amount.vat_cents).toBe(vat)
    expect(Number.isInteger(amount.vat_cents)).toBe(true)
  })

  it('een opgeslagen afwijkend btw-bedrag wordt ongewijzigd getoond en meegestuurd', async () => {
    const odd = { valid_from: '2026-12-01', period: 'month', net_cents: 200000, vat_cents: 41999 }
    // Uitgezet met een bestaande bedragregel: het formulier neemt die over.
    api.get.mockResolvedValue(data({}, { amounts: [odd] }))
    api.update.mockResolvedValue(data())
    await mount()
    await click(button('Meetellen als vaste kosten'))
    expect(text()).toContain(`Opgeslagen btw: ${euro(41999)}`)
    for (const rate of VAT_BUTTONS) expect(button(rate).getAttribute('aria-pressed')).toBe('false')
    await settle()
    expect(api.update.mock.calls[api.update.mock.calls.length - 1][1].amount).toEqual(odd)

    await click(button('Aanzetten'))
    const real = api.update.mock.calls.find((call) => !call[2]?.dryRun)!
    expect(real[1].amount).toEqual(odd)

    // Pas bij een nieuw bedrag of een btw-knop rekent de app opnieuw.
    await click(button('21%'))
    expect(text()).not.toContain('Opgeslagen btw')
  })

  it('in de lijst met bedragen staat het opgeslagen btw-bedrag, niet omgerekend', async () => {
    api.get.mockResolvedValue(enabled({}, { amounts: [{ ...AMOUNT, vat_cents: 41999 }] }))
    await mount()
    expect(container.querySelector('.contract-costs-amount')!.textContent!.replace(/\s+/g, ' ')).toContain(`+ ${euro(41999)} btw`)
  })
})

describe('ContractCostsSection: bedragen', () => {
  it('nieuw bedrag vanaf: dry_run toont de posten die hun oude bedrag houden', async () => {
    api.get.mockResolvedValue(enabled())
    const unchanged = [{ id: 1, week_key: '2026-W53', cost_date: '2026-12-28', status: 'confirmed', net_cents: 46154 }]
    api.addAmount.mockImplementation(async (_id, row, options) =>
      enabled({ dry_run: options?.dryRun === true, unchanged_items: unchanged }, { amounts: [AMOUNT, row], week: week(60000) }),
    )
    await mount()
    expect(text()).toContain(`${euro(55846)} per week incl. btw`)
    // Eén bedragregel: niet te verwijderen.
    expect(container.querySelector('.contract-costs-amount button')).toBeNull()
    expect(text()).toContain('De laatste bedragregel kan niet weg.')

    await click(button('Nieuw bedrag vanaf'))
    await type(field('net'), '2100')
    await type(field('valid_from'), '2026-12-21')
    await settle()
    expect(api.addAmount).toHaveBeenLastCalledWith(ID, { valid_from: '2026-12-21', period: 'month', net_cents: 210000, vat_cents: 44100 }, expect.objectContaining({ dryRun: true }))
    expect(text()).toContain(euro(60000))
    expect(text()).toContain('Deze bestaande kostenpost houdt zijn oude bedrag.')
    expect(container.querySelector('a[href="/kosten?week=2026-W53&status=confirmed"]')).not.toBeNull()

    await click(button('Bedrag opslaan'))
    expect(api.addAmount.mock.calls.filter((call) => !call[2]?.dryRun)).toHaveLength(1)
    expect(text()).toContain('Nieuw bedrag vanaf 21 december 2026 is opgeslagen. De bestaande post van week 53 (2026) houdt zijn oude bedrag')
    expect(costsChangedElsewhere).toHaveBeenCalled()
  })

  it('verwijderen: eerst dry_run met de posten die hun bedrag houden, dan bevestigen', async () => {
    const second = { valid_from: '2026-12-21', period: 'month', net_cents: 210000, vat_cents: 44100 }
    api.get.mockResolvedValue(enabled({}, { amounts: [AMOUNT, second] }))
    api.deleteAmount.mockResolvedValue(enabled({ unchanged_items: [{ id: 1, week_key: '2026-W53', cost_date: '2026-12-28', status: 'pending', net_cents: 48000 }] }))
    await mount()
    const rows = container.querySelectorAll('.contract-costs-amount')
    expect(rows).toHaveLength(2)
    await click(button('Verwijderen', rows[0]))
    expect(api.deleteAmount).toHaveBeenCalledWith(ID, '2026-12-21', expect.objectContaining({ dryRun: true }))
    expect(dialog()!.textContent).toContain('Deze bestaande kostenpost houdt zijn oude bedrag.')
    await click(button('Ja, verwijderen', dialog()!))
    expect(api.deleteAmount).toHaveBeenLastCalledWith(ID, '2026-12-21', expect.not.objectContaining({ dryRun: true }))
    expect(dialog()).toBeNull()
    expect(text()).toContain('Het bedrag vanaf 21 december 2026 is verwijderd.')
  })
})

describe('ContractCostsSection: stopdatum', () => {
  const afterEnd = () =>
    new ApiError(409, 'hw_contract_costs_after_end', 'Er staan 2 kostenposten met dagen na de stopdatum.', {
      details: {
        status: 409,
        stop_date: '2026-12-16',
        actions: ['keep', 'reject'],
        items: [
          { id: 5, week_key: '2026-W51', cost_date: '2026-12-14', status: 'confirmed', net_cents: 46154, partial: true, proposed_net_cents: 19780 },
          { id: 6, week_key: '2026-W52', cost_date: '2026-12-21', status: 'pending', net_cents: 46154, partial: false, proposed_net_cents: 0 },
        ],
      },
    })

  it('gedeeltelijke week niet te kiezen, met voorstel en link; reject met reject_ids en fouten uit rejected[]', async () => {
    api.get.mockResolvedValue(enabled())
    api.update.mockImplementation(async (_id, _input, options) => {
      if (options?.dryRun) return enabled({ dry_run: true }, { stop_date: '2026-12-16', week: null })
      if (!options?.choice) throw afterEnd()
      return enabled({ rejected: [{ id: 6, status: 'error', error: 'hw_costs_busy' }] }, { stop_date: '2026-12-16', week: null })
    })
    await mount()
    await click(button('Instellingen wijzigen'))
    await type(field('stop_date'), '2026-12-16')
    await settle()
    expect(text()).toContain('Geen weekbedrag')
    await click(button('Opslaan'))

    const box = dialog()!
    expect(box.textContent).toContain('Er staan al kostenposten na 16 december 2026')
    const partial = box.querySelector('.after-end-item')!
    expect(partial.textContent!.replace(/\s+/g, ' ')).toContain(`nu ${euro(46154)}, voorgesteld ${euro(19780)} excl. btw`)
    expect(partial.textContent).toContain('Heropen de post in Kosten, pas het bedrag aan en bevestig hem opnieuw.')
    expect(partial.querySelector('input')).toBeNull()
    expect(partial.querySelector('a')!.getAttribute('href')).toBe('/kosten?week=2026-W51&status=confirmed')
    expect(box.querySelectorAll('input[type="checkbox"]')).toHaveLength(1)

    await click(box.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(button('1 post weigeren', box))
    const last = api.update.mock.calls[api.update.mock.calls.length - 1]
    expect(last[2]?.choice).toEqual({ after_end: 'reject', reject_ids: [6] })
    expect(dialog()).toBeNull()
    expect(text()).toContain('Niet geweigerd: post 6: de week werd net bijgewerkt')
  })

  it('alles laten staan stuurt after_end=keep', async () => {
    api.get.mockResolvedValue(enabled())
    api.update.mockImplementation(async (_id, _input, options) => {
      if (options?.dryRun) return enabled()
      if (!options?.choice) throw afterEnd()
      return enabled({ rejected: [] }, { stop_date: '2026-12-16' })
    })
    await mount()
    await click(button('Instellingen wijzigen'))
    await type(field('stop_date'), '2026-12-16')
    await click(button('Opslaan'))
    await click(button('Alles laten staan', dialog()!))
    expect(api.update.mock.calls[api.update.mock.calls.length - 1][2]?.choice).toEqual({ after_end: 'keep' })
    expect(text()).toContain('De instellingen zijn opgeslagen.')
  })
})

describe('ContractCostsSection: loopt het contract nog?', () => {
  it('ja, met een nieuwe contracteinddatum', async () => {
    api.get.mockResolvedValue(enabled({ needs_running_check: true, contract_end_date: '2026-12-01' }))
    api.running.mockResolvedValue(enabled({ contract_end_date: '2027-12-01' }))
    await mount()
    expect(text()).toContain('Loopt dit contract nog? De contracteinddatum (1 december 2026) is voorbij')
    await click(button('Ja, het loopt nog'))
    await type(field('end_date'), '2027-12-01')
    await click(button('Opslaan'))
    expect(api.running).toHaveBeenCalledWith(ID, { running: true, end_date: '2027-12-01' }, expect.objectContaining({ choice: undefined }))
    expect(text()).not.toContain('Loopt dit contract nog?')
    expect(text()).toContain('De kosten lopen door.')
  })

  it('nee: "Kosten stoppen op" staat op de contracteinddatum en is aan te passen, met de 409-dialoog', async () => {
    api.get.mockResolvedValue(enabled({ needs_running_check: true, contract_end_date: '2026-12-01' }))
    api.running
      .mockRejectedValueOnce(new ApiError(409, 'hw_contract_costs_after_end', 'Er staat 1 kostenpost met dagen na de stopdatum.', { details: { stop_date: '2026-12-08', items: [{ id: 6, week_key: '2026-W52', cost_date: '2026-12-21', status: 'pending', net_cents: 46154, partial: false }] } }))
      .mockResolvedValueOnce(enabled({ rejected: [{ id: 6, status: 'rejected', error: null }] }, { stop_date: '2026-12-08' }))
    await mount()
    await click(button('Nee, het is gestopt'))
    expect(field('stop_date').value).toBe('2026-12-01')
    await type(field('stop_date'), '2026-12-08')
    await click(button('Kosten stoppen'))
    expect(api.running).toHaveBeenCalledWith(ID, { running: false, stop_date: '2026-12-08' }, expect.anything())
    await click(dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(button('1 post weigeren', dialog()!))
    expect(api.running).toHaveBeenLastCalledWith(ID, { running: false, stop_date: '2026-12-08' }, expect.objectContaining({ choice: { after_end: 'reject', reject_ids: [6] } }))
    expect(text()).toContain('De kosten stoppen op 8 december 2026. 1 kostenpost is geweigerd.')
  })
})

describe('ContractCostsSection: rechten en bijzondere gevallen', () => {
  it('can_write=false: alleen-lezen met de upgrade-melding (web)', async () => {
    api.get.mockResolvedValue(enabled({ can_write: false, needs_running_check: true, contract_end_date: '2026-12-01' }))
    await mount()
    expect(text()).toContain('Vaste kosten aanzetten en wijzigen kan met een abonnement met volledige financiële invoer.')
    expect(button('Bekijk abonnementen op de website')).toBeTruthy()
    expect(text()).toContain(`${euro(55846)} per week incl. btw`)
    expect(() => button('Nieuw bedrag vanaf')).toThrow()
    expect(() => button('Ja, het loopt nog')).toThrow()
    expect(text()).toContain('Pas zo nodig de contracteinddatum aan bij de contractgegevens.')
  })

  it.each(['capacitor-android', 'capacitor-ios'] as const)('%s: can_write=false zonder knop, met de vaste melding', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.get.mockResolvedValue(data({ can_write: false }))
    await mount()
    expect(text()).toContain('Dit zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(text()).not.toContain('Bekijk abonnementen')
    expect(() => button('Meetellen als vaste kosten')).toThrow()
  })

  it('403 hw_contract_costs_feature_required bij opslaan: melding met upgrade, op Android zonder knop', async () => {
    vi.mocked(getPlatform).mockReturnValue('capacitor-android')
    api.get.mockResolvedValue(data())
    api.update.mockImplementation(async (_id, _input, options) => {
      if (options?.dryRun) return data()
      throw new ApiError(403, 'hw_contract_costs_feature_required', 'Upgrade je abonnement om financiële invoer te gebruiken.')
    })
    await mount()
    await click(button('Meetellen als vaste kosten'))
    await type(field('net'), '2000')
    await click(button('Aanzetten'))
    expect(text()).toContain('Dit zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(text()).not.toContain('Upgrade je abonnement')
    expect(text()).not.toContain('Bekijk abonnementen')
  })

  it('supported=false: geen schakelaar, wel uitleg', async () => {
    api.get.mockResolvedValue(data({ supported: false, contract_type: 'Personeel' }))
    await mount()
    expect(text()).toContain('Vaste kosten voor personeelscontracten komen later.')
    expect(() => button('Meetellen als vaste kosten')).toThrow()
  })

  it('last_error als begrijpelijke melding', async () => {
    api.get.mockResolvedValue(enabled({}, { last_error: { code: 'hw_costs_busy', message: 'Bezet.', at: '2026-12-28T00:01:00Z' } }))
    await mount()
    expect(text()).toContain('De kostenpost van deze week kon niet worden aangemaakt, omdat de week op dat moment werd bijgewerkt')
    expect(text()).toContain('De app probeert het vannacht opnieuw.')
  })

  it('week null na de stopdatum', async () => {
    api.get.mockResolvedValue(enabled({}, { stop_date: '2026-12-10', week: null }))
    await mount()
    expect(text()).toContain('Geen: de kosten zijn gestopt')
  })

  it('uitzetten na bevestigen', async () => {
    api.get.mockResolvedValue(enabled())
    api.update.mockResolvedValue(data({ items: [costItemRaw(1)] }, { enabled: false, amounts: [AMOUNT] }))
    await mount()
    await click(button('Uitzetten'))
    await click(button('Ja, uitzetten', dialog()!))
    expect(api.update).toHaveBeenCalledWith(ID, { enabled: false }, expect.anything())
    expect(text()).toContain('De vaste kosten staan uit. Bestaande kostenposten blijven staan en tellen mee.')
  })
})
