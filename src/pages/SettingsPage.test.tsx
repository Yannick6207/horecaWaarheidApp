import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { settingsApi, type SettingsOverview } from '../api/settings'
import { SettingsPage } from './SettingsPage'

vi.mock('../api/settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/settings')>()),
  settingsApi: { get: vi.fn(), saveNotifications: vi.fn(), saveSecurity: vi.fn(), saveExport: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(settingsApi)

const settings: SettingsOverview = {
  notifications: {
    kpi: true,
    contracts: true,
    advice: false,
    frequency: 'weekly',
    frequency_options: [
      { key: 'direct', label: 'Direct' },
      { key: 'daily', label: 'Dagelijks overzicht' },
      { key: 'weekly', label: 'Wekelijks overzicht' },
    ],
    last_kpi_mail: {
      status: 'skipped_frequency',
      label: 'Overgeslagen door frequentie-instelling',
      time: '2026-12-20T10:15:00+01:00',
      time_label: '20-12-2026 10:15',
      hint: 'Zet de e-mail frequentie op Direct als je meteen een mail wilt ontvangen bij nieuwe KPI-waarschuwingen.',
    },
  },
  security: {
    login_email: true,
    two_factor: false,
    session_timeout: '240',
    session_timeout_options: [
      { key: '30', label: '30 minuten' },
      { key: '240', label: '4 uur' },
    ],
    last_two_factor_mail: null,
    last_login_mail: {
      status: 'failed',
      label: 'Niet verzonden',
      time: '2026-12-21T08:00:00+01:00',
      time_label: '21-12-2026 08:00',
      hint: 'WordPress kon de mail niet versturen. Controleer de SMTP/mailinstellingen van je hosting.',
    },
  },
  export: {
    default_period: 'current_month',
    default_format: 'pdf',
    include_financials: true,
    include_contracts: true,
    include_advices: false,
    period_options: [
      { key: 'current_week', label: 'Huidige week' },
      { key: 'current_month', label: 'Huidige maand' },
      { key: 'year', label: 'Huidig jaar' },
    ],
    format_options: [
      { key: 'pdf', label: 'PDF' },
      { key: 'csv', label: 'CSV' },
    ],
  },
}

let container: HTMLDivElement
let root: Root

const norm = (value: string | null | undefined) => (value ?? '').replace(/\s/g, ' ')
const text = () => norm(container.textContent)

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
        <SettingsPage />
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string, scope: ParentNode = container): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find((b) => b.textContent === label)
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

const card = (id: string) => container.querySelector<HTMLElement>(`#${id}`)!
const field = (id: string, name: string) => card(id).querySelector<HTMLInputElement & HTMLSelectElement>(`[name="${name}"]`)!

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function submit(id: string) {
  await act(async () => {
    card(id).querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

beforeEach(() => {
  api.get.mockReset()
  api.saveNotifications.mockReset()
  api.saveSecurity.mockReset()
  api.saveExport.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('SettingsPage', () => {
  it('laadstatus, daarna de drie blokken met de opgeslagen keuzes en de mailstatus', async () => {
    let resolve!: (value: SettingsOverview) => void
    api.get.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    expect(text()).toContain('Instellingen laden…')

    await act(async () => resolve(settings))
    await flush()

    expect(field('meldingen', 'kpi').checked).toBe(true)
    expect(field('meldingen', 'advice').checked).toBe(false)
    expect(field('meldingen', 'frequency').value).toBe('weekly')
    expect(norm(card('meldingen').textContent)).toContain('Laatste KPI-mailOvergeslagen door frequentie-instelling op 20-12-2026 10:15')
    expect(card('meldingen').textContent).toContain('Zet de e-mail frequentie op Direct')

    expect(field('beveiliging', 'login_email').checked).toBe(true)
    expect(field('beveiliging', 'two_factor').checked).toBe(false)
    // De sessietime-out staat niet in de app (open vraag 5).
    expect(card('beveiliging').querySelector('select')).toBeNull()
    expect(text()).not.toContain('Sessie verloopt')
    // Bij een mislukte mail geen SMTP-uitleg voor de klant, wel de status.
    expect(norm(card('beveiliging').textContent)).toContain('Laatste loginmailNiet verzonden op 21-12-2026 08:00')
    expect(text()).not.toContain('SMTP')
    expect(text()).not.toContain('Laatste 2FA-mail')

    expect(field('export', 'default_period').value).toBe('current_month')
    expect(field('export', 'default_format').value).toBe('pdf')
    expect(field('export', 'include_advices').checked).toBe(false)
    expect(card('export').querySelector('a')?.getAttribute('href')).toBe('/rapporten/export')
  })

  it('meldingen opslaan stuurt alle keuzes en toont de melding van de server', async () => {
    api.get.mockResolvedValueOnce(settings)
    api.saveNotifications.mockResolvedValueOnce({
      ...settings,
      notifications: { ...settings.notifications!, kpi: false, frequency: 'daily' },
      message: 'Meldingsvoorkeuren zijn opgeslagen.',
    })
    await mount()

    await click(field('meldingen', 'kpi'))
    await choose(field('meldingen', 'frequency'), 'daily')
    await submit('meldingen')

    expect(api.saveNotifications).toHaveBeenCalledWith({ kpi: false, contracts: true, advice: false, frequency: 'daily' }, expect.any(AbortSignal))
    expect(card('meldingen').querySelector('[role="status"]')?.textContent).toBe('Meldingsvoorkeuren zijn opgeslagen.')
    expect(field('meldingen', 'kpi').checked).toBe(false)
    expect(field('meldingen', 'frequency').value).toBe('daily')
  })

  it('beveiliging opslaan zonder sessietime-out; een ander blok houdt zijn wijzigingen', async () => {
    api.get.mockResolvedValueOnce(settings)
    api.saveSecurity.mockResolvedValueOnce({
      ...settings,
      security: { ...settings.security!, two_factor: true },
      message: 'Beveiligingsvoorkeuren zijn opgeslagen.',
    })
    await mount()

    await click(field('export', 'include_advices'))
    await click(field('beveiliging', 'two_factor'))
    await submit('beveiliging')

    expect(api.saveSecurity).toHaveBeenCalledWith({ login_email: true, two_factor: true }, expect.any(AbortSignal))
    expect(card('beveiliging').querySelector('[role="status"]')?.textContent).toBe('Beveiligingsvoorkeuren zijn opgeslagen.')
    expect(card('meldingen').querySelector('[role="status"]')).toBeNull()
    // Nog niet opgeslagen keuze in het exportblok blijft staan.
    expect(field('export', 'include_advices').checked).toBe(true)
  })

  it('export opslaan; een opgeslagen waarde die geen keuze is, wordt de eerste keuze (zoals de website)', async () => {
    api.get.mockResolvedValueOnce({ ...settings, export: { ...settings.export!, default_period: 'current_quarter' } })
    api.saveExport.mockResolvedValueOnce({ ...settings, message: 'Exportvoorkeuren zijn opgeslagen.' })
    await mount()

    expect(field('export', 'default_period').value).toBe('current_week')
    await choose(field('export', 'default_format'), 'csv')
    await submit('export')

    expect(api.saveExport).toHaveBeenCalledWith(
      { default_period: 'current_week', default_format: 'csv', include_financials: true, include_contracts: true, include_advices: false },
      expect.any(AbortSignal),
    )
    expect(card('export').querySelector('[role="status"]')?.textContent).toBe('Exportvoorkeuren zijn opgeslagen.')
  })

  it('fout bij opslaan in het blok zelf; de knop werkt weer', async () => {
    api.get.mockResolvedValueOnce(settings)
    api.saveExport.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
    await mount()

    await submit('export')

    expect(card('export').querySelector('[role="alert"]')?.textContent).toBe('Geen verbinding met de server.')
    expect(button('Exportvoorkeuren opslaan', card('export')).disabled).toBe(false)
  })

  it('lege status zonder instellingen', async () => {
    api.get.mockResolvedValueOnce({ notifications: null, security: null, export: null }).mockResolvedValueOnce(settings)
    await mount()

    expect(text()).toContain('Geen instellingen')
    await click(button('Opnieuw proberen'))
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(card('meldingen')).not.toBeNull()
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.get.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(settings)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(card('beveiliging')).not.toBeNull()
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.get.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    expect(container.querySelector('form')).toBeNull()
  })

  it('na een 401 bij opslaan geen melding', async () => {
    api.get.mockResolvedValueOnce(settings)
    api.saveNotifications.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()

    await submit('meldingen')
    expect(container.querySelector('.alert')).toBeNull()
  })
})
