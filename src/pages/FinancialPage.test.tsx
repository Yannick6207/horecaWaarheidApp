import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { financialApi, type FinancialOverview, type FinancialPreview } from '../api/financial'
import { ApiError } from '../api/http'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { FinancialPage, PREVIEW_DEBOUNCE_MS } from './FinancialPage'

vi.mock('../api/financial', async (importOriginal) => {
  const original = await importOriginal<typeof import('../api/financial')>()
  return {
    ...original,
    financialApi: { overview: vi.fn(), preview: vi.fn(), save: vi.fn() },
  }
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

const api = vi.mocked(financialApi)

function overview(extra: Partial<FinancialOverview> = {}): FinancialOverview {
  return {
    currency: 'EUR',
    today: '2025-03-14',
    current_week_key: '2025-W11',
    can_use_weekly: true,
    daily: [],
    weeks: [],
    ...extra,
  }
}

const registered: Partial<FinancialOverview> = {
  daily: [{ date: '2025-03-12', week_key: '2025-W11', omzet_0_btw_inclusief: 0, omzet_9_btw_inclusief: 109, omzet_21_btw_inclusief: 0, omzet: 100 }],
  weeks: [
    {
      week_key: '2025-W11',
      label: 'Week 11 (10 mrt - 16 mrt 2025)',
      start_date: '2025-03-10',
      omzet: 100,
      costs: { inkoopkosten: 10, personeelskosten: 20, huurkosten: 5, overige_kosten: 0 },
    },
  ],
}

function preview(extra: Partial<FinancialPreview> = {}): FinancialPreview {
  return {
    invoer_mode: 'daily',
    invoer_datum: '2025-03-12',
    week_key: '2025-W11',
    periode: '12 maart 2025',
    has_existing_day: true,
    figures: {
      dagomzet: 200,
      weekomzet: 200,
      inkoopkosten: 10,
      personeelskosten: 20,
      huurkosten: 5,
      overige_kosten: 0,
      totale_kosten: 35,
      brutowinst: 190,
      nettowinst: 165,
    },
    percentages: { brutowinstmarge: 95, winstmarge: 82.5, inkoopkosten: 5, personeelskosten: 10, huurkosten: 2.5 },
    fields: {},
    ...extra,
  }
}

const duplicateError = () =>
  new ApiError(409, 'hw_financial_duplicate', 'Voor deze datum bestaat al een omzetregistratie.', {
    details: {
      status: 409,
      date: '2025-03-12',
      existing: { omzet_0_btw_inclusief: 0, omzet_9_btw_inclusief: 109, omzet_21_btw_inclusief: 0, omzet: 100 },
      actions: ['add', 'replace', 'delete'],
    },
  })

let container: HTMLDivElement
let root: Root

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter>
        <FinancialPage />
      </MemoryRouter>,
    )
  })
  await flush()
}

/** Tekst met gewone spaties (Intl zet een harde spatie na het euroteken). */
function text(el: Element | null = container): string {
  return (el?.textContent ?? '').replace(/\s/g, ' ')
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label))
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

function input(name: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`input[name="${name}"]`)
  if (!found) throw new Error(`Veld "${name}" ontbreekt`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

async function type(name: string, value: string) {
  const el = input(name)
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submit() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

async function waitForPreview() {
  await act(async () => {
    vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS)
  })
  await flush()
}

beforeEach(() => {
  api.overview.mockReset()
  api.preview.mockReset().mockResolvedValue(preview())
  api.save.mockReset()
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('FinancialPage', () => {
  it('laadstatus, daarna een leeg formulier met de datum van vandaag en een lege lijst', async () => {
    let resolve!: (v: FinancialOverview) => void
    api.overview.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    expect(text()).toContain('Invoer laden')

    await act(async () => resolve(overview()))
    await flush()
    expect(input('invoer_datum').value).toBe('2025-03-14')
    expect(input('omzet_9_btw')).toBeTruthy()
    expect(container.querySelector('input[name="inkoopkosten"]')).toBeNull()
    expect(text()).toContain('Je hebt nog geen registraties.')
    expect(text()).toContain('Vul bedragen in')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.overview.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    api.overview.mockResolvedValueOnce(overview())
    await click(button('Opnieuw proberen'))
    expect(text()).toContain('Financiële invoer')
  })

  it('zonder weekinvoer: Weekkosten uitgeschakeld, met een link naar de abonnementen', async () => {
    api.overview.mockResolvedValueOnce(overview({ can_use_weekly: false }))
    await mount()

    expect(button('Weekkosten').disabled).toBe(true)
    await click(button('Weekkosten'))
    expect(container.querySelector('input[name="inkoopkosten"]')).toBeNull()

    await click(button('Bekijk abonnementen op de website'))
    expect(openExternal).toHaveBeenCalledWith('https://horecawaarheid.nl/abonnementen/')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: zonder weekinvoer de vaste tekst zonder knop', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.overview.mockResolvedValueOnce(overview({ can_use_weekly: false }))
    await mount()

    expect(text()).toContain('Weekkosten invoeren kan met een abonnement met volledige financiële invoer.')
    expect(text()).not.toContain('Bekijk abonnementen')
  })

  it('toont eerdere dag- en weekregistraties', async () => {
    api.overview.mockResolvedValueOnce(overview(registered))
    await mount()

    expect(text()).toContain('12 maart 2025')
    expect(text()).toContain('9%: € 109,00')
    expect(text()).toContain('Week 11 (10 mrt - 16 mrt 2025)')
    expect(text()).toContain('Kosten € 35,00')
  })

  it('live doorrekening pas na de debounce, en één keer voor snel typen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.overview.mockResolvedValueOnce(overview(registered))
    await mount()

    await type('invoer_datum', '2025-03-12')
    await type('omzet_9_btw', '21')
    await type('omzet_9_btw', '218')
    expect(api.preview).not.toHaveBeenCalled()
    expect(text()).toContain('Op 12 maart 2025 staat al € 100,00 omzet')

    await waitForPreview()
    expect(api.preview).toHaveBeenCalledTimes(1)
    expect(api.preview.mock.calls[0][0]).toEqual({ mode: 'daily', date: '2025-03-12', amounts: { omzet_9_btw: '218' } })
    expect(text()).toContain('Nettowinst€ 165,00')
    expect(text()).toContain('82,5%')
    expect(text()).toContain('vervangt')
  })

  it('veldfouten uit de preview staan meteen bij het veld', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.overview.mockResolvedValueOnce(overview())
    api.preview.mockResolvedValueOnce(preview({ fields: { omzet_9_btw: 'Omzet incl. btw (9%-tarief) moet numeriek zijn en mag niet negatief zijn.' } }))
    await mount()

    await type('omzet_9_btw', '-5')
    await waitForPreview()
    expect(text()).toContain('mag niet negatief zijn')
    expect(input('omzet_9_btw').getAttribute('aria-invalid')).toBe('true')
  })

  it('daginvoer opslaan: melding, leeg formulier en de lijst opnieuw geladen', async () => {
    api.overview.mockResolvedValueOnce(overview()).mockResolvedValueOnce(overview(registered))
    api.save.mockResolvedValueOnce({ status: 'saved', created: true, message: 'Financiele invoer is veilig opgeslagen.', entry_id: 3, week_key: '2025-W11' })
    await mount()

    await type('omzet_9_btw', '109')
    await submit()

    expect(api.save).toHaveBeenCalledWith({ mode: 'daily', date: '2025-03-14', amounts: { omzet_9_btw: '109' } }, undefined)
    expect(container.querySelector('[role="status"]')?.textContent).toContain('veilig opgeslagen')
    expect(input('omzet_9_btw').value).toBe('')
    expect(api.overview).toHaveBeenCalledTimes(2)
    expect(text()).toContain('12 maart 2025')
  })

  it('bestaande dag: dialoog, optellen stuurt add en sluit de dialoog', async () => {
    api.overview.mockResolvedValue(overview(registered))
    api.save
      .mockRejectedValueOnce(duplicateError())
      .mockResolvedValueOnce({ status: 'saved', created: false, message: 'Opgeslagen.', entry_id: 3, week_key: '2025-W11' })
    await mount()

    await type('invoer_datum', '2025-03-12')
    await type('omzet_21_btw', '121')
    await submit()

    const dialog = container.querySelector('[role="dialog"]')
    expect(text(dialog)).toContain('Op 12 maart 2025 staat al € 100,00 omzet')
    expect(document.activeElement?.textContent).toContain('Optellen')

    await click(button('Optellen bij de bestaande omzet'))
    expect(api.save).toHaveBeenLastCalledWith({ mode: 'daily', date: '2025-03-12', amounts: { omzet_21_btw: '121' } }, 'add')
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(text()).toContain('Opgeslagen.')
  })

  it('dialoog: vervangen en verwijderen sturen de keuze mee, annuleren slaat niets op', async () => {
    api.overview.mockResolvedValue(overview(registered))
    api.save
      .mockRejectedValueOnce(duplicateError())
      .mockRejectedValueOnce(duplicateError())
      .mockResolvedValueOnce({ status: 'deleted', message: 'Omzetregistratie is verwijderd.', date: '2025-03-12' })
      .mockRejectedValueOnce(duplicateError())
      .mockResolvedValueOnce({ status: 'saved', created: false, message: 'Vervangen.', entry_id: 3, week_key: '2025-W11' })
    await mount()
    await type('invoer_datum', '2025-03-12')
    await type('omzet_0_btw', '50')

    await submit()
    await click(button('Annuleren'))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(api.save).toHaveBeenCalledTimes(1)

    await submit()
    await click(button('Bestaande omzet verwijderen'))
    expect(api.save.mock.calls[2][1]).toBe('delete')
    expect(text()).toContain('Omzetregistratie is verwijderd.')

    await type('omzet_0_btw', '50')
    await submit()
    await click(button('Bestaande omzet vervangen'))
    expect(api.save.mock.calls[4][1]).toBe('replace')
    expect(text()).toContain('Vervangen.')
  })

  it('weekkosten zonder opgeslagen kosten: meteen opslaan, daarna lege velden', async () => {
    api.overview.mockResolvedValue(overview())
    api.save.mockResolvedValueOnce({ status: 'saved', created: true, message: 'Opgeslagen.', entry_id: 4, week_key: '2025-W11' })
    await mount()

    await click(button('Weekkosten'))
    expect(container.querySelector('input[name="omzet_9_btw"]')).toBeNull()
    expect(text()).not.toContain('Al opgeslagen voor deze week')
    await type('inkoopkosten', '10')
    await type('personeelskosten', '20')
    await submit()

    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(api.save).toHaveBeenCalledWith({ mode: 'weekly', date: '2025-03-14', amounts: { inkoopkosten: '10', personeelskosten: '20' } }, undefined)
    expect(input('inkoopkosten').value).toBe('')
    expect(api.overview).toHaveBeenCalledTimes(2)
  })

  it('weekkosten optellen: opgeslagen kosten boven de velden, preview met add, keuze bij opslaan', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.overview.mockResolvedValue(overview(registered))
    api.save.mockResolvedValueOnce({ status: 'saved', created: false, message: 'De kosten zijn bij deze week opgeteld.', entry_id: 4, week_key: '2025-W11' })
    await mount()

    await click(button('Weekkosten'))
    expect(text()).toContain('Al opgeslagen voor deze week: inkoop € 10,00 · personeel € 20,00 · huur € 5,00 · overig € 0,00.')
    expect(input('inkoopkosten').value).toBe('')

    await type('inkoopkosten', '150')
    await waitForPreview()
    expect(api.preview).toHaveBeenLastCalledWith({ mode: 'weekly', date: '2025-03-14', amounts: { inkoopkosten: '150' } }, expect.anything(), 'add')
    expect(text()).toContain('opgeslagen weekkosten plus wat je nu invult')

    await submit()
    expect(api.save).not.toHaveBeenCalled()
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Kosten voor deze week gevonden')

    await click(button('Bij de kosten optellen'))
    expect(api.save).toHaveBeenCalledWith({ mode: 'weekly', date: '2025-03-14', amounts: { inkoopkosten: '150' } }, 'add')
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(text()).toContain('De kosten zijn bij deze week opgeteld.')
    expect(input('inkoopkosten').value).toBe('')
  })

  it('weekkosten vervangen via de keuze, annuleren slaat niets op', async () => {
    api.overview.mockResolvedValue(overview(registered))
    api.save.mockResolvedValueOnce({ status: 'saved', created: false, message: 'Vervangen.', entry_id: 4, week_key: '2025-W11' })
    await mount()

    await click(button('Weekkosten'))
    await type('huurkosten', '600')
    await submit()
    await click(button('Annuleren'))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(api.save).not.toHaveBeenCalled()

    await submit()
    await click(button('Bestaande kosten vervangen'))
    expect(api.save).toHaveBeenCalledWith({ mode: 'weekly', date: '2025-03-14', amounts: { huurkosten: '600' } }, 'replace')
  })

  it('opgeslagen bedragen wijzigen: velden gevuld, opslaan vervangt zonder keuze; andere week leegt de velden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.overview.mockResolvedValue(overview(registered))
    api.save.mockResolvedValueOnce({ status: 'saved', created: false, message: 'Opgeslagen.', entry_id: 4, week_key: '2025-W11' })
    await mount()

    await click(button('Weekkosten'))
    await click(button('Opgeslagen bedragen wijzigen'))
    expect(input('inkoopkosten').value).toBe('10')
    expect(input('personeelskosten').value).toBe('20')
    expect(input('overige_kosten').value).toBe('')
    expect(text()).toContain('Opslaan vervangt ze.')

    await waitForPreview()
    expect(api.preview.mock.calls[api.preview.mock.calls.length - 1]?.[2]).toBeUndefined()

    await click(button('Stoppen met wijzigen'))
    expect(input('inkoopkosten').value).toBe('')

    await click(button('Opgeslagen bedragen wijzigen'))
    await type('inkoopkosten', '12,5')
    await submit()
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(api.save).toHaveBeenCalledWith(
      { mode: 'weekly', date: '2025-03-14', amounts: { inkoopkosten: '12,5', personeelskosten: '20', huurkosten: '5', overige_kosten: '' } },
      'replace',
    )

    await click(button('Opgeslagen bedragen wijzigen'))
    await type('invoer_datum', '2025-03-05')
    expect(input('inkoopkosten').value).toBe('')
    expect(text()).not.toContain('Al opgeslagen voor deze week')
  })

  it('400 toont de veldfout, 403 de upgrade-link', async () => {
    api.overview.mockResolvedValue(overview())
    api.save
      .mockRejectedValueOnce(new ApiError(400, 'hw_financial_invalid', 'Controleer de gemarkeerde velden.', { fields: { omzet: 'Vul omzet in.' } }))
      .mockRejectedValueOnce(new ApiError(403, 'hw_financial_feature_required', 'Beschikbaar vanaf Basic'))
    await mount()

    await submit()
    expect(text()).toContain('Vul omzet in.')
    expect(text()).toContain('Controleer de gemarkeerde velden.')

    await click(button('Weekkosten'))
    await type('inkoopkosten', '10')
    await submit()
    expect(text()).toContain('Beschikbaar vanaf Basic')
    await click(button('Bekijk abonnementen op de website'))
    expect(openExternal).toHaveBeenCalledWith('https://horecawaarheid.nl/abonnementen/')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: 403 geeft een melding over een groter abonnement, zonder knop (open vraag 16d)', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.overview.mockResolvedValue(overview())
    api.save.mockRejectedValueOnce(new ApiError(403, 'hw_financial_feature_required', 'Beschikbaar vanaf Basic'))
    await mount()

    await click(button('Weekkosten'))
    await type('inkoopkosten', '10')
    await submit()
    const alert = container.querySelector('[role="alert"]')!
    expect(alert.textContent).toBe('Dit zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(alert.querySelector('button')).toBeNull()
  })
})
