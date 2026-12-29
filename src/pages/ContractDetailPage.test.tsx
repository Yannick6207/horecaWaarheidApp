import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contractsApi, type ContractAnalysis, type ContractDetail } from '../api/contracts'
import { contractCosts, contractCostsApi } from '../api/contractCosts'
import { ApiError } from '../api/http'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { ContractDetailPage, STATUS_POLL_MS } from './ContractDetailPage'

vi.mock('../api/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/contracts')>()),
  contractsApi: { list: vi.fn(), detail: vi.fn(), status: vi.fn(), reanalyse: vi.fn(), remove: vi.fn() },
}))
vi.mock('../api/contractCosts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/contractCosts')>()),
  contractCostsApi: { get: vi.fn(), update: vi.fn(), addAmount: vi.fn(), deleteAmount: vi.fn(), running: vi.fn(), details: vi.fn() },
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

const api = vi.mocked(contractsApi)

const emptyAnalysis: ContractAnalysis = {
  status: 'completed',
  error: '',
  score: null,
  risk: '',
  risk_key: '',
  summary: '',
  confidence: null,
  clauses_reviewed: null,
  analyzed_at: null,
  analyzed_at_requires_reanalysis: false,
  points: [],
  positive_points: [],
  hidden_risks: [],
  advice_items: [],
  missing_parts: [],
  main_risks: [],
  improvement_advice: [],
  checklist_control: [],
}

function detail(analysis: Partial<ContractAnalysis> = {}, extra: Partial<ContractDetail> = {}): ContractDetail {
  return {
    contract: {
      id: 12,
      name: 'Huur pand',
      type: 'Huur',
      status: 'Actief',
      status_key: 'actief',
      risk: 'Gemiddeld',
      risk_key: 'middel',
      end_date: '2027-01-20',
      days_until_end: 30,
      score: 72,
      analysis_status: analysis.status ?? 'completed',
      created_at: null,
    },
    analysis: { ...emptyAnalysis, ...analysis },
    can_reanalyse: true,
    ...extra,
  }
}

const analyzed: Partial<ContractAnalysis> = {
  score: 72,
  risk: 'Gemiddeld',
  risk_key: 'middel',
  summary: 'Huurcontract met automatische verlenging.',
  confidence: 80,
  clauses_reviewed: 12,
  analyzed_at: '2026-12-20T10:00:00+00:00',
  points: [{ title: 'Automatische verlenging', description: 'Verlengt met vijf jaar.', priority: 'high', priority_label: 'Hoge prioriteit' }],
  positive_points: [{ title: 'Vaste huurprijs', description: 'Geen indexatie.', priority: 'low', priority_label: 'Lage prioriteit' }],
  checklist_control: [
    { point: 'Opzegtermijn', status: 'unclear', status_label: 'Onduidelijk', finding: 'Niet vermeld.', advice: 'Vraag om een termijn.', priority: '', priority_label: '' },
  ],
}

let container: HTMLDivElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s/g, ' ')

function ListStub() {
  const location = useLocation()
  return <p>Lijst: {(location.state as { notice?: string } | null)?.notice}</p>
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount(path = '/contracten/12') {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/contracten" element={<ListStub />} />
          <Route path="/contracten/:id" element={<ContractDetailPage />} />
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

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
  await flush()
}

beforeEach(() => {
  api.detail.mockReset()
  api.status.mockReset()
  api.reanalyse.mockReset()
  api.remove.mockReset()
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
  vi.mocked(getPlatform).mockReturnValue('web')
  // Vaste kosten staan uit; die worden in components/ContractCosts.test.tsx getest.
  vi.mocked(contractCostsApi.get).mockReset().mockResolvedValue(contractCosts({ contract_id: 12, supported: true, can_write: true, today: '2026-12-28', costs: { enabled: false }, items: [] }))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('ContractDetailPage', () => {
  it('laadt het contract van de route en toont de analyse', async () => {
    api.detail.mockResolvedValueOnce(detail(analyzed))
    await mount()

    expect(api.detail).toHaveBeenCalledWith(12, expect.any(AbortSignal))
    expect(text()).toContain('Huur pand')
    expect(text()).toContain('20 januari 2027')
    expect(container.querySelector('.score')?.textContent).toBe('72')
    expect(text()).toContain('Risico: Gemiddeld')
    expect(text()).toContain('80% betrouwbaarheid · 12 clausules beoordeeld · laatst geanalyseerd 20 dec 2026')
    expect(text()).toContain('Huurcontract met automatische verlenging.')
    expect(text()).toContain('AandachtspuntenAutomatische verlengingHoge prioriteit')
    expect(text()).toContain('Sterke punten')
    expect(text()).toContain('ChecklistcontroleOpzegtermijnOnduidelijk')
    expect(text()).not.toContain('Verborgen risico')
    expect(container.querySelector('a[href="/contracten/12/document"]')?.textContent).toContain('Document bekijken')
  })

  it('niet geanalyseerd, mislukt en een onbekende datum', async () => {
    api.detail.mockResolvedValueOnce(detail({ status: 'missing' }))
    await mount()
    expect(text()).toContain('Dit contract is nog niet geanalyseerd.')
    act(() => root.unmount())
    container.remove()

    api.detail.mockResolvedValueOnce(detail({ ...analyzed, status: 'failed', error: 'De analyse duurde te lang.', analyzed_at: null, analyzed_at_requires_reanalysis: true }))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('De analyse duurde te lang. Hieronder staat de vorige analyse.')
    expect(text()).toContain('Van deze analyse is de datum onbekend.')
  })

  it('404: contract niet gevonden', async () => {
    api.detail.mockRejectedValueOnce(new ApiError(404, 'hw_contract_not_found', 'Contract niet gevonden.'))
    await mount()
    expect(text()).toContain('Contract niet gevonden')
    expect(container.querySelector('button')).toBeNull()
  })

  it('een ongeldig id vraagt niets op', async () => {
    await mount('/contracten/abc')
    expect(api.detail).not.toHaveBeenCalled()
    expect(text()).toContain('Contract niet gevonden')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.detail.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(detail(analyzed))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')
    await click(button('Opnieuw proberen'))
    expect(text()).toContain('Huurcontract met automatische verlenging.')
  })

  it('opnieuw analyseren: processing, status volgen en daarna het resultaat laden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.detail.mockResolvedValueOnce(detail(analyzed)).mockResolvedValueOnce(detail({ ...analyzed, score: 85, risk_key: 'laag' }))
    api.reanalyse.mockResolvedValueOnce({ contract_id: 12, status: 'processing', error: '', analyzed_at: null })
    api.status
      .mockResolvedValueOnce({ contract_id: 12, status: 'processing', error: '', analyzed_at: null })
      .mockResolvedValueOnce({ contract_id: 12, status: 'completed', error: '', analyzed_at: '2026-12-21T10:00:00+00:00' })
    await mount()

    await click(button('Opnieuw analyseren'))
    expect(api.reanalyse).toHaveBeenCalledWith(12)
    expect(text()).toContain('Je contract wordt geanalyseerd')
    expect(button('Opnieuw analyseren').disabled).toBe(true)
    expect(api.status).not.toHaveBeenCalled()

    await advance(STATUS_POLL_MS)
    expect(api.status).toHaveBeenCalledTimes(1)
    expect(text()).toContain('Je contract wordt geanalyseerd')

    await advance(STATUS_POLL_MS)
    expect(api.status).toHaveBeenCalledTimes(2)
    expect(api.detail).toHaveBeenCalledTimes(2)
    expect(container.querySelector('.score')?.textContent).toBe('85')
    expect(text()).toContain('Contract is opnieuw geanalyseerd.')

    await advance(STATUS_POLL_MS * 3)
    expect(api.status).toHaveBeenCalledTimes(2)
  })

  it('een analyse die mislukt tijdens het volgen geeft de melding van de server', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.detail.mockResolvedValueOnce(detail({ status: 'processing' })).mockResolvedValueOnce(detail({ status: 'failed', error: 'PDF zonder tekst.' }))
    api.status.mockResolvedValueOnce({ contract_id: 12, status: 'failed', error: 'PDF zonder tekst.', analyzed_at: null })
    await mount()

    await advance(STATUS_POLL_MS)
    expect(text()).toContain('PDF zonder tekst.')
    expect(container.querySelectorAll('.alert-error')).toHaveLength(1)
    expect(text()).not.toContain('Je contract wordt geanalyseerd')
  })

  it('analyselimiet: knop uit met link, en 403 bij opnieuw analyseren geeft de upgrade-link', async () => {
    api.detail.mockResolvedValueOnce(detail(analyzed, { can_reanalyse: false }))
    await mount()
    expect(button('Opnieuw analyseren').disabled).toBe(true)
    expect(text()).toContain('Je analyselimiet voor deze maand is bereikt.')
    act(() => root.unmount())
    container.remove()

    api.detail.mockResolvedValueOnce(detail(analyzed))
    api.reanalyse.mockRejectedValueOnce(new ApiError(403, 'hw_contract_analysis_limit', 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.'))
    await mount()
    await click(button('Opnieuw analyseren'))
    expect(container.querySelector('.alert-error')?.textContent).toContain('Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.')
    await click(button('Bekijk abonnementen op de website'))
    expect(openExternal).toHaveBeenCalledWith('https://horecawaarheid.nl/abonnementen/')
  })

  it('een analyse die op de limiet stuitte: de melding van de server', async () => {
    api.detail.mockResolvedValueOnce(detail({ ...analyzed, status: 'failed', error: 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.', error_code: 'analysis_limit_reached' }))
    await mount()
    expect(text()).toContain('Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: limietmeldingen met de zin over een groter abonnement, zonder knop (open vraag 16d)', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.detail.mockResolvedValueOnce(detail({ ...analyzed, status: 'failed', error: 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.', error_code: 'analysis_limit_reached' }, { can_reanalyse: false }))
    await mount()
    expect(container.querySelector('.alert-error')?.textContent).toContain('Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren.')
    expect(container.querySelector('.field-hint')?.textContent).toBe('Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren. ')
    expect(text()).not.toContain('Upgrade')
    expect(text()).not.toContain('Bekijk abonnementen')
    act(() => root.unmount())
    container.remove()

    api.detail.mockResolvedValueOnce(detail(analyzed))
    api.reanalyse.mockRejectedValueOnce(new ApiError(403, 'hw_contract_analysis_limit', 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.'))
    await mount()
    await click(button('Opnieuw analyseren'))
    const notice = container.querySelector('.alert-error')!
    expect(notice.textContent).toBe('Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren.')
    expect(notice.querySelector('button')).toBeNull()
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: limiet bereikt tijdens het volgen, herkend aan error_code', async (platform) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.detail
      .mockResolvedValueOnce(detail({ status: 'processing' }))
      .mockResolvedValueOnce(detail({ status: 'failed', error: 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.', error_code: 'analysis_limit_reached' }))
    api.status.mockResolvedValueOnce({ contract_id: 12, status: 'failed', error: 'Je analyselimiet voor deze maand is bereikt. Upgrade je abonnement om verder te analyseren.', error_code: 'analysis_limit_reached', analyzed_at: null })
    await mount()

    await advance(STATUS_POLL_MS)
    expect(text()).toContain('Je analyselimiet voor deze maand is bereikt. Met een groter abonnement kun je meer contracten analyseren.')
    expect(text()).not.toContain('Upgrade')
  })

  it('een andere mislukte analyse blijft op iOS de melding van de server', async () => {
    vi.mocked(getPlatform).mockReturnValue('capacitor-ios')
    api.detail.mockResolvedValueOnce(detail({ ...analyzed, status: 'failed', error: 'Het document is verwerkt, maar de analyse kon niet worden uitgevoerd.', error_code: 'hw_claude_http_error' }))
    await mount()
    expect(container.querySelector('.alert-error')?.textContent).toContain('Het document is verwerkt, maar de analyse kon niet worden uitgevoerd.')
  })

  it('opnieuw analyseren dat meteen mislukt: één melding, in het analyseblok', async () => {
    api.detail
      .mockResolvedValueOnce(detail(analyzed))
      .mockResolvedValueOnce(detail({ ...analyzed, status: 'failed', error: 'De analyse kon niet worden gestart. Probeer het opnieuw.' }))
    api.reanalyse.mockResolvedValueOnce({ contract_id: 12, status: 'failed', error: 'De analyse kon niet worden gestart. Probeer het opnieuw.', error_code: 'schedule_failed', analyzed_at: null })
    await mount()

    await click(button('Opnieuw analyseren'))
    await flush()
    const alerts = container.querySelectorAll('.alert-error')
    expect(alerts).toHaveLength(1)
    expect(alerts[0].textContent).toContain('De analyse kon niet worden gestart. Probeer het opnieuw.')
  })

  it('429 bij opnieuw analyseren toont de melding', async () => {
    api.detail.mockResolvedValueOnce(detail(analyzed))
    api.reanalyse.mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Te veel heranalysepogingen.'))
    await mount()
    await click(button('Opnieuw analyseren'))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Te veel heranalysepogingen.')
    expect(button('Opnieuw analyseren').disabled).toBe(false)
  })

  it('verwijderen: bevestigen, annuleren, en daarna terug naar de lijst met een melding', async () => {
    api.detail.mockResolvedValueOnce(detail(analyzed))
    api.remove.mockResolvedValueOnce({ status: 'deleted', contract_id: 12, message: 'Contract is verwijderd.' })
    await mount()

    await click(button('Verwijderen'))
    expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain('Huur pand')
    expect(document.activeElement?.textContent).toBe('Annuleren')
    await click(button('Annuleren'))
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect(api.remove).not.toHaveBeenCalled()

    await click(button('Verwijderen'))
    await click(button('Ja, verwijderen'))
    expect(api.remove).toHaveBeenCalledWith(12)
    expect(text()).toContain('Lijst: Contract is verwijderd.')
  })

  it('verwijderen mislukt: dialoog dicht en de melding', async () => {
    api.detail.mockResolvedValueOnce(detail(analyzed))
    api.remove.mockRejectedValueOnce(new ApiError(500, 'hw_contract_delete_failed', 'Het contract kon niet worden verwijderd.'))
    await mount()

    await click(button('Verwijderen'))
    await click(button('Ja, verwijderen'))
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('kon niet worden verwijderd')
  })
  it('contractgegevens wijzigen via /details werkt ook bij can_write=false', async () => {
    api.detail.mockResolvedValue(detail(analyzed))
    vi.mocked(contractCostsApi.get).mockResolvedValue(contractCosts({ contract_id: 12, supported: true, can_write: false, today: '2026-12-28', costs: { enabled: false }, items: [] }))
    vi.mocked(contractCostsApi.details).mockResolvedValue({ ...detail(analyzed).contract, end_date: '2027-06-30', supplier: 'Vastgoed BV' })
    await mount()
    expect(text()).toContain('Vaste kosten aanzetten en wijzigen kan met een abonnement')
    expect(text()).toContain('De contracteinddatum gebruikt de app alleen voor de waarschuwing dat het contract afloopt.')

    await click(button('Einddatum of leverancier wijzigen'))
    const set = async (name: string, value: string) => {
      const el = container.querySelector<HTMLInputElement>(`[name="${name}"]`)!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    await set('end_date', '2027-06-30')
    await set('supplier', 'Vastgoed BV')
    await click(button('Opslaan'))
    expect(contractCostsApi.details).toHaveBeenCalledWith(12, { end_date: '2027-06-30', supplier: 'Vastgoed BV' }, expect.any(AbortSignal))
    expect(text()).toContain('De contractgegevens zijn opgeslagen.')
    expect(text()).toContain('30 juni 2027')
    expect(text()).toContain('Vastgoed BV')
    // Het blok vaste kosten laadt opnieuw (leverancier).
    expect(contractCostsApi.get).toHaveBeenCalledTimes(2)
  })

  it('/details: veldfout bij de leverancier', async () => {
    api.detail.mockResolvedValue(detail(analyzed))
    vi.mocked(contractCostsApi.details).mockRejectedValue(
      new ApiError(400, 'hw_contract_costs_invalid', 'Dit contract telt mee als vaste kosten; de leverancier is dan verplicht.', { fields: { supplier: 'Dit contract telt mee als vaste kosten; de leverancier is dan verplicht.' } }),
    )
    await mount()
    await click(button('Einddatum of leverancier wijzigen'))
    await click(button('Opslaan'))
    expect(container.querySelector('[name="supplier"]')!.closest('.field')!.textContent).toContain('de leverancier is dan verplicht')
  })

  describe('melding bij verwijderen over bestaande kostenposten', () => {
    const NOTE = 'Kostenposten die al uit dit contract zijn gemaakt, blijven staan en blijven meetellen.'
    const post = (id: number, status: string) => ({ id, status, source: 'contract', week_key: '2026-W53', counts: null, review_flags: [] })
    const costs = (extra: Record<string, unknown>) => contractCosts({ contract_id: 12, supported: true, can_write: true, today: '2026-12-28', costs: { enabled: false }, items: [], ...extra })

    async function deleteDialogText() {
      api.detail.mockResolvedValue(detail(analyzed))
      await mount()
      await click(button('Verwijderen'))
      return container.querySelector('[role="alertdialog"]')?.textContent ?? ''
    }

    it('nul posten: geen melding', async () => {
      vi.mocked(contractCostsApi.get).mockResolvedValue(costs({ costs: { enabled: true }, items: [] }))
      expect(await deleteDialogText()).not.toContain(NOTE)
    })

    it('vaste kosten uit, maar nog posten: wel de melding', async () => {
      vi.mocked(contractCostsApi.get).mockResolvedValue(costs({ costs: { enabled: false }, items: [post(1, 'confirmed')] }))
      expect(await deleteDialogText()).toContain(NOTE)
    })

    it('een post bij Te bevestigen: wel de melding', async () => {
      vi.mocked(contractCostsApi.get).mockResolvedValue(costs({ costs: { enabled: true }, items: [post(1, 'pending')] }))
      expect(await deleteDialogText()).toContain(NOTE)
    })

    it('alleen geweigerde posten: geen melding; een volle lijst geweigerd: onbekend, dus wel', async () => {
      vi.mocked(contractCostsApi.get).mockResolvedValue(costs({ items: [post(1, 'rejected'), post(2, 'rejected')] }))
      expect(await deleteDialogText()).not.toContain(NOTE)
      act(() => root.unmount())
      container.remove()

      vi.mocked(contractCostsApi.get).mockResolvedValue(costs({ items: Array.from({ length: 10 }, (_, i) => post(i + 1, 'rejected')) }))
      expect(await deleteDialogText()).toContain(NOTE)
    })

    it('ophalen mislukt (aantal onbekend): wel de melding', async () => {
      vi.mocked(contractCostsApi.get).mockRejectedValue(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
      expect(await deleteDialogText()).toContain(NOTE)
    })

    it('nog niet geladen: wel de melding', async () => {
      vi.mocked(contractCostsApi.get).mockReturnValue(new Promise(() => {}))
      expect(await deleteDialogText()).toContain(NOTE)
    })

    it('contracttype zonder vaste kosten: geen melding', async () => {
      vi.mocked(contractCostsApi.get).mockResolvedValue(costs({ supported: false, contract_type: 'Personeel' }))
      expect(await deleteDialogText()).not.toContain(NOTE)
    })
  })
})
