import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportsApi, type ExportFile, type ExportOptions } from '../api/exports'
import { ApiError } from '../api/http'
import { sitePage } from '../config'
import { openExternal } from '../native/openExternal'
import { saveExport } from '../native/saveExport'
import { getPlatform } from '../platform'
import { ExportPage } from './ExportPage'

vi.mock('../api/exports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/exports')>()),
  exportsApi: { options: vi.fn(), download: vi.fn(), mail: vi.fn() },
}))
vi.mock('../native/saveExport', () => ({ saveExport: vi.fn() }))
vi.mock('../native/openExternal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/openExternal')>()),
  openExternal: vi.fn(),
}))
vi.mock('../platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform')>()),
  getPlatform: vi.fn(() => 'web'),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(exportsApi)
const save = vi.mocked(saveExport)
const open = vi.mocked(openExternal)
const platform = vi.mocked(getPlatform)

const upgradeUrl = sitePage('abonnementen')

const options: ExportOptions = {
  formats: [
    { key: 'pdf', label: 'PDF', available: true, upgrade_message: '' },
    { key: 'xls', label: 'Excel', available: false, upgrade_message: 'Excel-export is beschikbaar vanaf Pro.' },
    { key: 'csv', label: 'CSV', available: true, upgrade_message: '' },
    { key: 'json', label: 'JSON', available: true, upgrade_message: '' },
  ],
  periods: [
    { key: 'current_week', label: 'Huidige week' },
    { key: 'current_month', label: 'Huidige maand' },
    { key: 'previous_month', label: 'Vorige maand' },
    { key: 'quarter', label: 'Huidig kwartaal' },
    { key: 'year', label: 'Huidig jaar' },
  ],
  templates: [
    { key: 'default', label: 'Maandrapport' },
    { key: 'kpi', label: 'KPI-analyse' },
  ],
  defaults: { format: 'pdf', period: 'current_month', include_financials: true, include_contracts: true, include_advices: false },
  email: 'eigenaar@example.nl',
  upgrade_url: upgradeUrl,
}

const pdfFile: ExportFile = { data: new ArrayBuffer(4), filename: 'horecawaarheid-rapport-7.pdf', contentType: 'application/pdf' }

let container: HTMLDivElement
let root: Root

const norm = (value: string | null | undefined) => (value ?? '').replace(/\s/g, ' ')
const text = () => norm(container.textContent)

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
      <MemoryRouter initialEntries={[{ pathname: '/rapporten/export', state }]}>
        <Routes>
          <Route path="/rapporten/export" element={<ExportPage />} />
          <Route path="/rapporten" element={<p>Rapportscherm</p>} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label || b.textContent?.startsWith(label))
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

const radio = (group: string, label: string) => {
  const found = Array.from(container.querySelectorAll(`[role="radiogroup"][aria-label="${group}"] [role="radio"]`)).find((b) => b.textContent?.startsWith(label))
  if (!found) throw new Error(`Keuze "${label}" ontbreekt in ${group}`)
  return found as HTMLButtonElement
}

const checkbox = (label: string) => {
  const found = Array.from(container.querySelectorAll('label.checkbox')).find((l) => l.textContent === label)
  return found!.querySelector('input') as HTMLInputElement
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

beforeEach(() => {
  api.options.mockReset()
  api.download.mockReset()
  api.mail.mockReset()
  save.mockReset()
  open.mockReset()
  platform.mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ExportPage', () => {
  it('laadstatus, daarna de keuzes uit de export-instellingen', async () => {
    let resolve!: (value: ExportOptions) => void
    api.options.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()

    expect(text()).toContain('Exportopties laden…')
    await act(async () => resolve(options))
    await flush()

    expect(text()).not.toContain('Exportopties laden…')
    expect(radio('Formaat', 'PDF').getAttribute('aria-checked')).toBe('true')
    expect(radio('Sjabloon', 'Maandrapport').getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('select')!.value).toBe('current_month')
    expect(checkbox('Financiële gegevens').checked).toBe(true)
    expect(checkbox('Contracten').checked).toBe(true)
    expect(checkbox('Adviezen').checked).toBe(false)
    expect(button('Downloaden').disabled).toBe(false)
    expect(text()).toContain('naar eigenaar@example.nl')
    expect(container.querySelector('a.back-link')?.getAttribute('href')).toBe('/rapporten')
  })

  it('downloaden met de gekozen keuzes en opslaan via saveExport', async () => {
    api.options.mockResolvedValueOnce(options)
    api.download.mockResolvedValueOnce(pdfFile)
    save.mockResolvedValueOnce('saved')
    await mount()

    await click(radio('Sjabloon', 'KPI-analyse'))
    await choose(container.querySelector('select')!, 'previous_month')
    await click(checkbox('Adviezen'))
    await click(checkbox('Contracten'))
    await click(button('Downloaden'))

    expect(api.download).toHaveBeenCalledWith(
      { format: 'pdf', template: 'kpi', period: 'previous_month', include_financials: true, include_contracts: false, include_advices: true },
      expect.any(AbortSignal),
    )
    expect(save).toHaveBeenCalledWith(pdfFile)
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Opgeslagen: horecawaarheid-rapport-7.pdf')
  })

  it('vanaf het rapportscherm: de gekozen periode van het rapport, en terug naar een gewone periode', async () => {
    api.options.mockResolvedValue(options)
    api.download.mockResolvedValue(pdfFile)
    api.mail.mockResolvedValueOnce({ status: 'sent', email: 'eigenaar@example.nl', template: 'default' })
    save.mockResolvedValue('saved')
    await mount({ period: 'month', anchor: '2026-11', label: 'November 2026' })

    const select = container.querySelector('select')!
    expect(select.value).toBe('report')
    expect(select.options[0].textContent).toBe('November 2026 (uit het rapport)')
    await click(button('Downloaden'))
    expect(api.download.mock.calls[0][0]).toMatchObject({ period: 'current_month', anchor: '2026-11' })

    await click(button('Mail rapport'))
    await click(button('Versturen'))
    expect(api.mail.mock.calls[0][0]).toMatchObject({ period: 'current_month', anchor: '2026-11' })

    await choose(select, 'previous_month')
    await click(button('Downloaden'))
    expect(api.download.mock.calls[1][0].period).toBe('previous_month')
    expect(api.download.mock.calls[1][0].anchor).toBeUndefined()

    await choose(select, 'report')
    await click(button('Downloaden'))
    expect(api.download.mock.calls[2][0]).toMatchObject({ period: 'current_month', anchor: '2026-11' })
  })

  it('een kwartaal uit het rapport wordt de periode quarter; een ongeldige state telt niet', async () => {
    api.options.mockResolvedValue(options)
    api.download.mockResolvedValue(pdfFile)
    await mount({ period: 'quarter', anchor: '2026-Q3', label: 'Kwartaal 3 2026' })
    await click(button('Downloaden'))
    expect(api.download.mock.calls[0][0]).toMatchObject({ period: 'quarter', anchor: '2026-Q3' })
    act(() => root.unmount())
    container.remove()

    await mount({ period: 'dag', anchor: '2026-11-01', label: 'x' })
    const select = container.querySelector('select')!
    expect(select.value).toBe('current_month')
    expect(Array.from(select.options).some((o) => o.value === 'report')).toBe(false)
    await click(button('Downloaden'))
    expect(api.download.mock.calls[1][0].anchor).toBeUndefined()
  })

  it('het sjabloon staat alleen bij PDF; op een telefoon heet de knop Delen en volgt er geen melding', async () => {
    platform.mockReturnValue('capacitor-android')
    api.options.mockResolvedValueOnce(options)
    api.download.mockResolvedValueOnce({ ...pdfFile, filename: 'export.csv' })
    save.mockResolvedValueOnce('shared')
    await mount()

    await click(radio('Formaat', 'CSV'))
    expect(container.querySelector('[aria-label="Sjabloon"]')).toBeNull()
    await click(button('Delen'))

    expect(api.download.mock.calls[0][0].format).toBe('csv')
    expect(save).toHaveBeenCalled()
    expect(container.querySelector('.alert')).toBeNull()
  })

  it('een vergrendeld formaat toont de upgrade-melding met een link, en downloaden kan niet', async () => {
    api.options.mockResolvedValueOnce(options)
    await mount()

    await click(radio('Formaat', 'Excel'))
    expect(text()).toContain('Excel-export is beschikbaar vanaf Pro.')
    expect(button('Downloaden').disabled).toBe(true)

    await click(button('Bekijk abonnementen'))
    expect(open).toHaveBeenCalledWith(upgradeUrl)
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: een vergrendeld formaat toont een melding over een groter abonnement, zonder knop (open vraag 16d)', async (p) => {
    platform.mockReturnValue(p)
    api.options.mockResolvedValueOnce(options)
    await mount()

    await click(radio('Formaat', 'Excel'))
    const alert = container.querySelector('.alert-warning')!
    expect(alert.textContent).toBe('Dit formaat zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(alert.querySelector('button')).toBeNull()
    expect(text()).toContain('(niet in je abonnement)')
  })

  it('zonder beschikbaar standaardformaat wordt het eerste beschikbare gekozen; current_quarter wordt quarter', async () => {
    api.options.mockResolvedValueOnce({ ...options, defaults: { ...options.defaults, format: 'xls', period: 'current_quarter' } })
    await mount()

    expect(radio('Formaat', 'PDF').getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('select')!.value).toBe('quarter')
  })

  it('403 bij downloaden: melding met de upgradelink van de server', async () => {
    api.options.mockResolvedValueOnce(options)
    api.download.mockRejectedValueOnce(
      new ApiError(403, 'hw_export_feature_required', 'PDF-export is beschikbaar vanaf Basis.', { details: { feature: 'export_pdf', upgrade_url: upgradeUrl } }),
    )
    await mount()

    await click(button('Downloaden'))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('PDF-export is beschikbaar vanaf Basis.')
    expect(save).not.toHaveBeenCalled()
    await click(button('Bekijk abonnementen'))
    expect(open).toHaveBeenCalledWith(upgradeUrl)
    expect(button('Downloaden').disabled).toBe(false)
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: 403 bij delen geeft een melding over een groter abonnement, zonder knop', async (p) => {
    platform.mockReturnValue(p)
    api.options.mockResolvedValueOnce(options)
    api.download.mockRejectedValueOnce(
      new ApiError(403, 'hw_export_feature_required', 'PDF-export is beschikbaar vanaf Basis.', { details: { feature: 'export_pdf', upgrade_url: upgradeUrl } }),
    )
    await mount()

    await click(button('Delen'))
    const alert = container.querySelector('[role="alert"]')!
    expect(alert.textContent).toBe('Dit formaat zit niet in je huidige abonnement, wel in een groter abonnement.')
    expect(alert.querySelector('button')).toBeNull()
  })

  it('429: zo opnieuw proberen', async () => {
    api.options.mockResolvedValueOnce(options)
    api.download.mockRejectedValueOnce(new ApiError(429, 'hw_api_rate_limited', 'Te veel exportaanvragen. Probeer het zo opnieuw.'))
    await mount()

    await click(button('Downloaden'))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Probeer het zo opnieuw.')
  })

  it('mail: bevestiging met het e-mailadres, daarna verstuurd', async () => {
    api.options.mockResolvedValueOnce(options)
    api.mail.mockResolvedValueOnce({ status: 'sent', email: 'eigenaar@example.nl', template: 'kpi' })
    await mount()

    await click(radio('Sjabloon', 'KPI-analyse'))
    await click(button('Mail rapport'))
    const dialog = container.querySelector('[role="alertdialog"]')!
    expect(norm(dialog.textContent)).toContain('We sturen het rapport (KPI-analyse) als PDF naar eigenaar@example.nl.')
    expect(api.mail).not.toHaveBeenCalled()

    await click(button('Versturen'))
    expect(api.mail).toHaveBeenCalledWith(expect.objectContaining({ template: 'kpi', period: 'current_month' }), expect.any(AbortSignal))
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Het rapport is verzonden naar eigenaar@example.nl.')
  })

  it('mail annuleren verstuurt niets; bij CSV mailt het Maandrapport', async () => {
    api.options.mockResolvedValueOnce(options)
    api.mail.mockResolvedValueOnce({ status: 'sent', email: 'eigenaar@example.nl', template: 'default' })
    await mount()

    await click(button('Mail rapport'))
    await click(button('Annuleren'))
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect(api.mail).not.toHaveBeenCalled()

    await click(radio('Sjabloon', 'KPI-analyse'))
    await click(radio('Formaat', 'CSV'))
    await click(button('Mail rapport'))
    expect(norm(container.querySelector('[role="alertdialog"]')!.textContent)).toContain('(Maandrapport)')
    await click(button('Versturen'))
    expect(api.mail.mock.calls[0][0].template).toBe('default')
  })

  it('mislukte mail: de melding van de server', async () => {
    api.options.mockResolvedValueOnce(options)
    api.mail.mockRejectedValueOnce(new ApiError(500, 'hw_export_mail_failed', 'Het rapport kon niet worden verzonden. Probeer het later opnieuw.'))
    await mount()

    await click(button('Mail rapport'))
    await click(button('Versturen'))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Het rapport kon niet worden verzonden.')
    expect(button('Mail rapport').disabled).toBe(false)
  })

  it('zonder PDF in het pakket kan mailen niet', async () => {
    api.options.mockResolvedValueOnce({ ...options, formats: options.formats.map((f) => (f.key === 'pdf' ? { ...f, available: false, upgrade_message: 'PDF vanaf Basis.' } : f)) })
    await mount()

    expect(button('Mail rapport').disabled).toBe(true)
    expect(text()).toContain('PDF zit niet in je abonnement.')
  })

  it('lege status zonder formaten', async () => {
    api.options.mockResolvedValueOnce({ ...options, formats: [] }).mockResolvedValueOnce(options)
    await mount()

    expect(text()).toContain('Geen exportopties')
    await click(button('Opnieuw proberen'))
    expect(api.options).toHaveBeenCalledTimes(2)
    expect(button('Downloaden')).toBeTruthy()
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.options.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(options)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(api.options).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(button('Downloaden')).toBeTruthy()
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.options.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    expect(container.querySelector('[role="radiogroup"]')).toBeNull()
  })

  it('na een 401 bij downloaden geen melding', async () => {
    api.options.mockResolvedValueOnce(options)
    api.download.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()

    await click(button('Downloaden'))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })
})
