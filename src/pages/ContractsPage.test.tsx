import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatCents } from '../lib/format'
import { contractsApi, type ContractSummary, type ContractsList } from '../api/contracts'
import { ApiError } from '../api/http'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { ContractsPage } from './ContractsPage'

vi.mock('../api/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/contracts')>()),
  contractsApi: { list: vi.fn(), examples: vi.fn(), detail: vi.fn(), status: vi.fn(), reanalyse: vi.fn(), remove: vi.fn() },
}))
vi.mock('../native/openExternal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/openExternal')>()),
  openExternal: vi.fn(),
}))
vi.mock('../platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform')>()),
  getPlatform: vi.fn(() => 'web'),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(contractsApi)

function contract(id: number, extra: Partial<ContractSummary> = {}): ContractSummary {
  return {
    id,
    name: `Contract ${id}`,
    type: 'Huur',
    status: 'Actief',
    status_key: 'actief',
    risk: 'Gemiddeld',
    risk_key: 'middel',
    end_date: '2027-01-20',
    days_until_end: 30,
    score: 72,
    analysis_status: 'completed',
    created_at: '2026-12-01T10:00:00+00:00',
    ...extra,
  }
}

function list(extra: Partial<ContractsList> = {}): ContractsList {
  return { contracts: [], expiry_alerts: [], can_reanalyse: true, limit_notice: '', subscription: null, ...extra }
}

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s/g, ' ')

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount(state?: unknown) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[{ pathname: '/contracten', state }]}>
        <Routes>
          <Route path="/contracten" element={<ContractsPage />} />
          <Route path="/contracten/nieuw" element={<p>Upload geopend</p>} />
          <Route path="/contracten/voorbeelden/:key" element={<p>Voorbeeld geopend</p>} />
          <Route path="/contracten/:id" element={<p>Detail geopend</p>} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label))
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

beforeEach(() => {
  api.list.mockReset()
  api.examples.mockReset().mockResolvedValue([])
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ContractsPage', () => {
  it('laadstatus, daarna de lijst met status, risico en analysestatus', async () => {
    let resolve!: (v: ContractsList) => void
    api.list.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    expect(text()).toContain('Contracten laden')

    await act(async () =>
      resolve(
        list({
          contracts: [
            contract(1, { name: 'Huur pand' }),
            contract(2, { name: 'Energie', type: 'Energie', status: 'Verlopen', status_key: 'verlopen', risk_key: '', end_date: null, analysis_status: 'missing' }),
          ],
        }),
      ),
    )
    await flush()

    expect(text()).toContain('Huur pand')
    expect(text()).toContain('Huur · 20 januari 2027')
    expect(text()).toContain('Risico: Gemiddeld')
    expect(text()).toContain('Energie · Doorlopend · Niet geanalyseerd')
    expect(text()).toContain('Risico: Niet beschikbaar')
    expect(container.querySelector('.badge.tone-red')?.textContent).toBe('Verlopen')
  })

  it('een contract openen gaat naar het detail', async () => {
    api.list.mockResolvedValueOnce(list({ contracts: [contract(7, { name: 'Huur pand' })] }))
    await mount()
    await click(container.querySelector<HTMLAnchorElement>('a[href="/contracten/7"]')!)
    expect(text()).toContain('Detail geopend')
  })

  it('verloopwaarschuwingen voor bijna verlopen en verlopen contracten', async () => {
    api.list.mockResolvedValueOnce(
      list({
        contracts: [contract(1), contract(2)],
        expiry_alerts: [
          { id: 1, name: 'Huur pand', days: 30 },
          { id: 2, name: 'Energie', days: -10 },
        ],
      }),
    )
    await mount()
    expect(text()).toContain('Huur pand loopt over 30 dagen af.')
    expect(text()).toContain('Energie is 10 dagen geleden verlopen.')
  })

  it('leeg: uploaden kan in de app', async () => {
    api.list.mockResolvedValueOnce(list())
    await mount()
    expect(text()).toContain('Je hebt nog geen contracten.')
    expect(text()).not.toContain('op de website')
    await click(container.querySelector<HTMLAnchorElement>('a[href="/contracten/nieuw"]')!)
    expect(text()).toContain('Upload geopend')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('limietmelding met een link naar de abonnementen', async () => {
    api.list.mockResolvedValueOnce(list({ contracts: [contract(1)], limit_notice: 'Je hebt je analyselimiet voor deze maand al bereikt.' }))
    await mount()
    expect(text()).toContain('analyselimiet')
    expect(container.querySelector('a[href="/contracten/nieuw"]')).toBeNull()
    await click(button('Bekijk abonnementen op de website'))
    expect(openExternal).toHaveBeenCalledWith('https://horecawaarheid.nl/abonnementen/')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: limietmelding met de zin over een groter abonnement, zonder knop', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.list.mockResolvedValueOnce(list({ contracts: [contract(1)], limit_notice: 'Je hebt je analyselimiet voor deze maand al bereikt.' }))
    await mount()
    expect(text()).toContain('Je hebt je analyselimiet voor deze maand al bereikt. Met een groter abonnement kun je meer contracten analyseren.')
    expect(text()).not.toContain('Bekijk abonnementen')
  })

  it('melding na verwijderen (via de navigatiestate)', async () => {
    api.list.mockResolvedValueOnce(list())
    await mount({ notice: 'Contract is verwijderd.' })
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Contract is verwijderd.')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.list.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    api.list.mockResolvedValueOnce(list({ contracts: [contract(1, { name: 'Huur pand' })] }))
    await click(button('Opnieuw proberen'))
    expect(text()).toContain('Huur pand')
  })

  it('voorbeeldcontracten: een kaart met een link per voorbeeld', async () => {
    api.list.mockResolvedValueOnce(list({ contracts: [contract(1)] }))
    api.examples.mockResolvedValueOnce([
      { key: 'goed', title: 'Goede arbeidsovereenkomst', label: 'Goede voorwaarden', description: 'Heldere afspraken.', tone: 'green' },
      { key: 'slecht', title: 'Risicovolle arbeidsovereenkomst', label: 'Verborgen risico’s', description: 'Onduidelijk salaris.', tone: 'red' },
    ])
    await mount()
    expect(text()).toContain('Voorbeeldcontracten')
    expect(container.querySelector('a[href="/contracten/voorbeelden/slecht"] .badge.tone-red')?.textContent).toBe('Verborgen risico’s')
    await click(container.querySelector<HTMLAnchorElement>('a[href="/contracten/voorbeelden/goed"]')!)
    expect(text()).toContain('Voorbeeld geopend')
  })

  it('voorbeelden laden mislukt: geen kaart, de lijst werkt gewoon', async () => {
    api.list.mockResolvedValueOnce(list({ contracts: [contract(1, { name: 'Huur pand' })] }))
    api.examples.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
    await mount()
    expect(text()).toContain('Huur pand')
    expect(text()).not.toContain('Voorbeeldcontracten')
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })
  it('vaste kosten: "€ x per week" incl. btw en een markering bij "Loopt dit contract nog?"', async () => {
    api.list.mockResolvedValueOnce(
      list({
        contracts: [
          contract(1, { name: 'Huur pand', supplier: 'Vastgoed BV', costs: { enabled: true, category: 'huurkosten', week_gross_cents: 55846, needs_running_check: true } }),
          contract(2, { name: 'Energie', costs: { enabled: false, category: null, week_gross_cents: null, needs_running_check: false } }),
          contract(3, { name: 'Oud contract zonder blok' }),
        ],
      }),
    )
    await mount()
    const rows = container.querySelectorAll('.contract-row')
    expect(rows[0].textContent!.replace(/\s+/g, ' ')).toContain(`Vaste kosten: ${formatCents(55846).replace(/\s+/g, ' ')} per week incl. btw`)
    expect(rows[0].querySelector('.badge.tone-orange')?.textContent).toBe('Loopt dit contract nog?')
    expect(rows[1].textContent).not.toContain('Vaste kosten')
    expect(rows[1].textContent).not.toContain('Loopt dit contract nog?')
    expect(rows[2].textContent).not.toContain('Vaste kosten')
  })
})
