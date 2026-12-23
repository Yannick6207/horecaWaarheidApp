import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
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

async function mount(path = '/kassa/5') {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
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
      },
    ],
  })
  api.revenue.mockResolvedValue({ connection_id: 5, from: '2026-12-10', to: '2026-12-23', days: [] })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('PosConnectionPage', () => {
  it('toont de koppeling en de omzet van de laatste 14 dagen met de syncstatus per dag', async () => {
    api.connections.mockResolvedValueOnce(overview())
    api.revenue.mockResolvedValueOnce({
      connection_id: 5,
      from: '2026-12-10',
      to: '2026-12-23',
      days: [day('2026-12-22'), day('2026-12-21', { sync_status: 'skipped_manual', sync_status_label: 'Niet verwerkt: je hebt deze dag zelf ingevoerd of aangepast.' })],
    })
    await mount()

    expect(container.querySelector('h1')?.textContent).toBe('Bar')
    expect(text()).toContain('KassaTestkassa')
    expect(text()).toContain('Locatie-IDloc-1')
    expect(api.revenue).toHaveBeenCalledWith(5, { from: '2026-12-10', to: '2026-12-23' }, expect.any(AbortSignal))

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

  it('omzet ophalen: standaard de laatste 7 dagen t/m gisteren, resultaat per dag, overzicht ververst', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()
    expect(byId('pos-import-from').value).toBe('2026-12-16')
    expect(byId('pos-import-to').value).toBe('2026-12-22')

    await type(byId('pos-import-from'), '2026-12-21')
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
    const revenueCalls = api.revenue.mock.calls.length
    await submit(formWith('pos-import-from'))

    expect(api.importRevenue).toHaveBeenCalledWith(5, { from: '2026-12-21', to: '2026-12-22' }, expect.any(AbortSignal))
    const result = container.querySelector('.pos-import-result')!
    expect(result.textContent).toContain('1 dag opgehaald; daarna gestopt: De kassa reageerde niet op tijd.')
    expect(result.querySelectorAll('.badge')[0].textContent).toBe('Verwerkt')
    expect(result.querySelectorAll('.badge')[1].textContent).toBe('Mislukt')
    expect(text()).toContain('Fout bij laatste poging')
    expect(api.revenue.mock.calls.length).toBe(revenueCalls + 1)
  })

  it('omzet ophalen: ongeldige periode blokkeert de knop; 429 toont de wachttijd', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()

    await type(byId('pos-import-from'), '2026-10-01')
    expect(button('Omzet ophalen').disabled).toBe(true)
    expect(text()).toContain('Kies een periode van 1 tot 31 dagen, niet in de toekomst.')
    await type(byId('pos-import-from'), '2026-12-22')
    expect(button('Omzet ophalen').disabled).toBe(false)

    api.importRevenue.mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Even geduld.', { retryAfter: 61 }))
    await submit(formWith('pos-import-from'))
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Dit kan eens per minuut per koppeling. Probeer het opnieuw over 1 minuut en 1 seconde.')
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
    act(() => root.unmount())
    container.remove()

    api.connections.mockResolvedValueOnce(overview({ can_use: false }))
    await mount()
    expect(text()).toContain('Kassakoppelingen zitten in de pakketten Plus en Pro.')
    expect(() => button('Bewerken')).toThrow()
    expect(text()).not.toContain('Omzet ophalen')
    expect(text()).toContain('Opgehaalde omzet')
    expect(text()).toContain('Nog geen omzet opgehaald in deze periode.')
  })

  it('onbekende koppeling', async () => {
    api.connections.mockResolvedValueOnce(overview({ connections: [] }))
    await mount('/kassa/99')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Deze kassakoppeling bestaat niet (meer).')
    expect(container.querySelector('a.back-link')?.getAttribute('href')).toBe('/kassa')
  })

  it('andere periode voor het omzetoverzicht', async () => {
    api.connections.mockResolvedValueOnce(overview())
    await mount()
    await type(byId('pos-revenue-from'), '2026-11-01')
    await type(byId('pos-revenue-to'), '2026-11-30')
    await submit(formWith('pos-revenue-from'))
    expect(api.revenue).toHaveBeenLastCalledWith(5, { from: '2026-11-01', to: '2026-11-30' }, expect.any(AbortSignal))
  })
})
