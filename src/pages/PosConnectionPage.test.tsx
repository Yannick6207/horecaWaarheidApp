import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { posApi, type PosConnection, type PosConnectionsOverview, type PosRevenueDay } from '../api/pos'
import { PosConnectionPage } from './PosConnectionPage'

vi.mock('../api/pos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/pos')>()),
  posApi: { providers: vi.fn(), connections: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), test: vi.fn(), importRevenue: vi.fn(), revenue: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(posApi)

function connection(extra: Partial<PosConnection> = {}): PosConnection {
  return {
    id: 5,
    provider: 'test',
    provider_label: 'Testkassa',
    provider_available: true,
    auth: 'fields',
    label: 'Bar',
    external_location_id: 'loc-1',
    status: 'active',
    status_label: 'Actief',
    last_error: null,
    last_attempt_at: '2026-12-23T05:00:00+00:00',
    last_success_at: '2026-12-23T05:00:00+00:00',
    created_at: '2026-12-22T10:00:00+00:00',
    updated_at: '2026-12-23T05:00:00+00:00',
    ...extra,
  }
}

const overview = (extra: Partial<PosConnectionsOverview> = {}): PosConnectionsOverview => ({ can_use: true, max_connections: 10, connections: [connection()], ...extra })

function day(date: string, extra: Partial<PosRevenueDay> = {}): PosRevenueDay {
  return {
    date,
    gross_cents: 123456,
    net_cents: 110000,
    vat_cents: 13456,
    vat_lines: [
      { rate: 900, gross_cents: 54500, net_cents: 50000, vat_cents: 4500 },
      { rate: 2100, gross_cents: 68956, net_cents: 60000, vat_cents: 8956 },
    ],
    sync_status: 'synced',
    sync_status_label: 'Verwerkt in je dagregistratie.',
    synced_at: '2026-12-23T05:00:00+00:00',
    imported_at: '2026-12-23T05:00:00+00:00',
    updated_at: '2026-12-23T05:00:00+00:00',
    ...extra,
  }
}

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s/g, ' ')

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

let routeState: unknown
let routeKey: string

/** Houdt de huidige navigate-state en locatiesleutel bij voor de tests. */
function LocationProbe() {
  const location = useLocation()
  routeState = location.state
  routeKey = location.key
  return null
}

async function mount(path = '/kassa/5', state?: unknown) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[{ pathname: path, state }]}>
        <LocationProbe />
        <Routes>
          <Route path="/kassa/:id" element={<PosConnectionPage />} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

const byId = (id: string) => container.querySelector<HTMLInputElement & HTMLSelectElement>(`#${id}`)!

async function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

async function submit(form: HTMLFormElement) {
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

const formWith = (id: string) => byId(id).closest('form')!

/** Wacht tot de lijst de gewijzigde periode oppakt (na de pauze van 400 ms). */
async function waitForPeriod() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 450))
  })
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 23, 12, 0, 0))
  Object.values(api).forEach((fn) => fn.mockReset())
  api.providers.mockResolvedValue({
    can_use: true,
    providers: [
      {
        id: 'test',
        label: 'Testkassa',
        auth: 'fields',
        fields: [
          { key: 'api_key', label: 'API-sleutel', type: 'secret', required: true, options: [] },
          { key: 'scenario', label: 'Dagtype', type: 'select', required: false, options: ['normal', 'zero'] },
        ],
        icon: null,
      },
    ],
  })
  api.revenue.mockResolvedValue({ connection_id: 5, from: '2026-12-16', to: '2026-12-22', days: [] })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('PosConnectionPage', () => {
  it('toont de koppeling en de omzet van de 7 dagen t/m gisteren met de syncstatus per dag', async () => {
    api.connections.mockResolvedValueOnce(overview())
    api.revenue.mockResolvedValueOnce({
      connection_id: 5,
      from: '2026-12-16',
      to: '2026-12-22',
      days: [day('2026-12-22'), day('2026-12-21', { sync_status: 'skipped_manual', sync_status_label: 'Niet verwerkt: je hebt deze dag zelf ingevoerd of aangepast.' })],
    })
    await mount()

    expect(container.querySelector('h1')?.textContent).toBe('Bar')
    expect(text()).toContain('KassaTestkassa')
    expect(text()).toContain('Locatie-IDloc-1')
    expect(api.revenue).toHaveBeenCalledWith(5, { from: '2026-12-16', to: '2026-12-22' }, expect.any(AbortSignal))
    expect(container.querySelectorAll('input[type="date"]')).toHaveLength(2) // één periode
    expect(text()).toContain('16 december 2026 t/m 22 december 2026')

    const rows = container.querySelectorAll('.pos-revenue > li')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('22 december 2026')
    const row0 = (rows[0].textContent ?? '').replace(/\s/g, ' ')
    expect(row0).toContain('€ 1.234,56')
    expect(rows[0].querySelector('.badge')?.textContent).toBe('Verwerkt')
    expect(rows[0].querySelector('.badge')?.classList.contains('tone-green')).toBe(true)
    expect(row0).toContain('9% btw (incl.)€ 545,00')
    expect(row0).toContain('21% btw (incl.)€ 689,56')
    expect(rows[1].querySelector('.badge')?.textContent).toBe('Niet verwerkt')
    expect(rows[1].querySelector('.badge')?.classList.contains('tone-orange')).toBe(true)
    expect(rows[1].textContent).toContain('je hebt deze dag zelf ingevoerd')
  })

  it('omzet ophalen haalt de gekozen periode op en ververst de lijst van die periode', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()
    expect(byId('pos-period-from').value).toBe('2026-12-16')
    expect(byId('pos-period-to').value).toBe('2026-12-22')

    await type(byId('pos-period-from'), '2026-12-21')
    api.importRevenue.mockResolvedValueOnce({
      ok: false,
      from: '2026-12-21',
      to: '2026-12-22',
      imported: 1,
      failed: 1,
      days: [
        { date: '2026-12-21', ok: true, sync_status: 'synced', sync_status_label: 'Verwerkt in je dagregistratie.', error: null },
        { date: '2026-12-22', ok: false, sync_status: null, sync_status_label: null, error: { code: 'hw_pos_timeout', message: 'De kassa reageerde niet op tijd.' } },
      ],
      connection: connection({ status: 'error', status_label: 'Fout bij laatste poging', last_error: { code: 'hw_pos_timeout', message: 'De kassa reageerde niet op tijd.' } }),
    })
    api.revenue.mockResolvedValueOnce({ connection_id: 5, from: '2026-12-21', to: '2026-12-22', days: [day('2026-12-21')] })
    await click(button('Omzet ophalen'))

    expect(api.importRevenue).toHaveBeenCalledWith(5, { from: '2026-12-21', to: '2026-12-22' }, expect.any(AbortSignal))
    expect(api.revenue).toHaveBeenLastCalledWith(5, { from: '2026-12-21', to: '2026-12-22' }, expect.any(AbortSignal))
    expect(container.querySelector('.pos-import-result')?.textContent).toBe('1 dag opgehaald; gestopt bij 22 december 2026: De kassa reageerde niet op tijd.')
    expect(container.querySelectorAll('.pos-revenue > li')).toHaveLength(1)
    expect(text()).toContain('Fout bij laatste poging')

    // Nog een keer dezelfde periode: de lijst wordt opnieuw geladen.
    api.importRevenue.mockResolvedValueOnce({ ok: true, from: '2026-12-21', to: '2026-12-22', imported: 2, failed: 0, days: [], connection: connection() })
    const revenueCalls = api.revenue.mock.calls.length
    await click(button('Omzet ophalen'))
    expect(api.revenue.mock.calls.length).toBe(revenueCalls + 1)
    expect(container.querySelector('.pos-import-result')?.textContent).toBe('2 dagen opgehaald.')
  })

  it('periode: ongeldig laadt niets en blokkeert ophalen, langer dan 31 dagen alleen het ophalen; vandaag geeft een waarschuwing; 429 toont de wachttijd', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()
    expect(() => button('Tonen')).toThrow() // de lijst volgt de periode, zonder knop
    const revenueCalls = api.revenue.mock.calls.length

    await type(byId('pos-period-from'), '2026-01-01')
    await waitForPeriod()
    expect(api.revenue.mock.calls.length).toBe(revenueCalls)
    expect(button('Omzet ophalen').disabled).toBe(true)
    expect(text()).toContain('Kies een periode van 1 tot 92 dagen, niet in de toekomst.')

    await type(byId('pos-period-from'), '2026-11-01')
    expect(button('Omzet ophalen').disabled).toBe(true)
    expect(text()).toContain('Ophalen kan voor hoogstens 31 dagen tegelijk.')
    expect(text()).not.toContain('Vandaag is nog niet voorbij')

    await type(byId('pos-period-from'), '2026-12-22')
    await type(byId('pos-period-to'), '2026-12-23')
    expect(button('Omzet ophalen').disabled).toBe(false)
    expect(text()).not.toContain('Ophalen kan voor hoogstens')
    expect(text()).toContain('Vandaag is nog niet voorbij: de omzet van vandaag is nog niet volledig.')

    api.importRevenue.mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Even geduld.', { retryAfter: 61 }))
    await click(button('Omzet ophalen'))
    // De fout staat in de sectie Omzet (bij de knop), niet bovenaan de pagina.
    expect(container.querySelector('.pos-import-result')?.textContent).toBe('Dit kan eens per minuut per koppeling. Probeer het opnieuw over 1 minuut en 1 seconde.')
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1)
    // De lijst toont de gekozen periode met wat er al is opgehaald.
    expect(api.revenue).toHaveBeenLastCalledWith(5, { from: '2026-12-22', to: '2026-12-23' }, expect.any(AbortSignal))
    expect(text()).toContain('22 december 2026 t/m 23 december 2026')

    // Een andere periode kiezen wist de foutmelding.
    await type(byId('pos-period-from'), '2026-12-21')
    await waitForPeriod()
    expect(container.querySelector('.pos-import-result')).toBeNull()
    expect(api.revenue).toHaveBeenLastCalledWith(5, { from: '2026-12-21', to: '2026-12-23' }, expect.any(AbortSignal))
  })

  it('bewerken: alleen label en locatie, of ook nieuwe inloggegevens (lege sleutel = huidige houden)', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()

    await click(button('Bewerken'))
    expect(byId('pos-edit-label').value).toBe('Bar')
    expect(container.querySelector('[name="api_key"]')).toBeNull() // pas na "Inloggegevens wijzigen"
    await type(byId('pos-edit-label'), 'Terras')
    api.update.mockResolvedValueOnce({ connection: connection({ label: 'Terras' }), test: null })
    await submit(formWith('pos-edit-label'))
    expect(api.update).toHaveBeenCalledWith(5, { label: 'Terras', external_location_id: 'loc-1' }, expect.any(AbortSignal))
    expect(container.querySelector('h1')?.textContent).toBe('Terras')
    expect(container.querySelector('[role="status"]')?.textContent).toBe('De koppeling is opgeslagen.')

    await click(button('Bewerken'))
    await act(async () => {
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
    })
    expect(text()).toContain('Laat leeg om de opgeslagen waarde te houden.')
    await type(container.querySelector<HTMLSelectElement>('[name="scenario"]')!, 'zero')
    api.update.mockResolvedValueOnce({ connection: connection({ label: 'Terras' }), test: { ok: false, error: { code: 'hw_pos_timeout', message: 'De kassa reageerde niet op tijd.' } } })
    await submit(formWith('pos-edit-label'))
    expect(api.update).toHaveBeenLastCalledWith(5, { label: 'Terras', external_location_id: 'loc-1', credentials: { api_key: '', scenario: 'zero' } }, expect.any(AbortSignal))
    expect(container.querySelector('.alert-warning')?.textContent).toBe('De koppeling is opgeslagen, maar de verbinding werkt niet: De kassa reageerde niet op tijd.')
  })

  it('uitgeschakeld: geen test en geen ophalen; zonder pakket alleen de omzet', async () => {
    api.connections.mockResolvedValueOnce(overview({ connections: [connection({ status: 'disabled', status_label: 'Uitgeschakeld' })] }))
    await mount()
    expect(() => button('Verbinding testen')).toThrow()
    expect(text()).toContain('Deze koppeling staat uit.')
    expect(() => button('Omzet ophalen')).toThrow()
    expect(byId('pos-period-from')).not.toBeNull()
    act(() => root.unmount())
    container.remove()

    api.connections.mockResolvedValueOnce(overview({ can_use: false }))
    await mount()
    expect(text()).toContain('Kassakoppelingen zitten in de pakketten Plus en Pro.')
    expect(() => button('Bewerken')).toThrow()
    expect(text()).not.toContain('Omzet ophalen')
    expect(text()).not.toContain('Deze koppeling staat uit.')
    expect(container.querySelector('.button-row button.button-primary')).toBeNull()
    expect(text()).toContain('Nog geen omzet opgehaald in deze periode.')
    await type(byId('pos-period-from'), '2026-12-01')
    await waitForPeriod()
    expect(api.revenue).toHaveBeenLastCalledWith(5, { from: '2026-12-01', to: '2026-12-22' }, expect.any(AbortSignal))
  })

  it('melding uit de navigate-state: getoond en daarna uit de state gewist (verversen toont hem niet opnieuw)', async () => {
    api.connections.mockResolvedValue(overview())
    await mount('/kassa/5', { notice: { tone: 'success', text: 'Bar is gekoppeld en de verbinding werkt.' } })
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Bar is gekoppeld en de verbinding werkt.')
    expect(routeState).toBeNull()
    const keyAfterClear = routeKey
    await flush()
    expect(routeKey).toBe(keyAfterClear) // geen herhaald navigeren
    expect(api.connections).toHaveBeenCalledTimes(1) // de koppeling wordt niet opnieuw geladen
    act(() => root.unmount())
    container.remove()

    // Verversen: dezelfde URL zonder state.
    await mount('/kassa/5', null)
    expect(text()).not.toContain('is gekoppeld en de verbinding werkt')
  })

  it('onbekende koppeling', async () => {
    api.connections.mockResolvedValueOnce(overview({ connections: [] }))
    await mount('/kassa/99')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Deze kassakoppeling bestaat niet (meer).')
    expect(container.querySelector('a.back-link')?.getAttribute('href')).toBe('/kassa')
  })

  it('andere periode (tot 92 dagen): de lijst volgt na een korte pauze, zonder op te halen; Enter toont meteen', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()
    expect(api.revenue).toHaveBeenCalledTimes(1)

    await type(byId('pos-period-from'), '2026-10-01')
    await type(byId('pos-period-to'), '2026-11-30')
    expect(api.revenue).toHaveBeenCalledTimes(1) // nog in de pauze
    await waitForPeriod()
    expect(api.revenue).toHaveBeenCalledTimes(2) // één verzoek voor beide wijzigingen
    expect(api.revenue).toHaveBeenLastCalledWith(5, { from: '2026-10-01', to: '2026-11-30' }, expect.any(AbortSignal))
    expect(api.importRevenue).not.toHaveBeenCalled()
    expect(text()).toContain('1 oktober 2026 t/m 30 november 2026')

    await type(byId('pos-period-to'), '2026-11-15')
    await submit(formWith('pos-period-from'))
    expect(api.revenue).toHaveBeenLastCalledWith(5, { from: '2026-10-01', to: '2026-11-15' }, expect.any(AbortSignal))
    await waitForPeriod()
    expect(api.revenue).toHaveBeenCalledTimes(3) // de pauze laadt niet nog een keer
  })
})
