import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { subscriptionApi, type AddonsOverview, type PlansOverview } from '../api/subscription'
import { sitePage } from '../config'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { PlansPage } from './PlansPage'

vi.mock('../api/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/subscription')>()),
  subscriptionApi: {
    get: vi.fn(),
    payments: vi.fn(),
    invoices: vi.fn(),
    invoicePdf: vi.fn(),
    cancelPreview: vi.fn(),
    cancel: vi.fn(),
    plans: vi.fn(),
    addons: vi.fn(),
    cancelAddon: vi.fn(),
  },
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

const api = vi.mocked(subscriptionApi)
const open = vi.mocked(openExternal)

const limits = { monthly_analyses: 15, stored_analyses: 25, monthly_ai_chat: 10, users: 1 }

const plans: PlansOverview = {
  current_plan: 'basic',
  manage_url: sitePage('abonnementen'),
  plans: [
    {
      id: 'basic',
      name: 'Basic',
      amount_cents: 4900,
      currency: 'EUR',
      price_label: '€ 49,00 p/m',
      target: 'Kleine horecaondernemer met maandelijkse controle.',
      popular: false,
      features: [{ key: 'financial_input', label: 'Volledige financiele invoer' }],
      features_visible: 7,
      limits,
      limit_labels: ['Analyses: 15 p/m', 'Opslag: 25 analyses', 'AI-chat: 10 berichten p/m', 'Gebruikers: 1'],
      current: true,
    },
    {
      id: 'plus',
      name: 'Plus',
      amount_cents: 6495,
      currency: 'EUR',
      price_label: '€ 64,95 p/m',
      target: 'Groeiende zaak die rapporten en diepere analyses nodig heeft.',
      popular: true,
      features: [{ key: 'export_csv', label: 'CSV-export' }],
      features_visible: 7,
      limits,
      limit_labels: ['Analyses: 100 p/m'],
      current: false,
    },
  ],
}

const addons: AddonsOverview = {
  plan: 'basic',
  intro: 'Analyse-, opslag- en AI-chatbundels zijn 90 dagen geldig. Extra gebruikers worden maandelijks gefactureerd.',
  available: true,
  message: '',
  products: [
    { key: 'analyses_5', label: '+5 analyses', resource: 'analyses', quantity: 5, amount_cents: 495, currency: 'EUR', amount_label: '€ 4,95', recurring: false },
    { key: 'extra_user', label: 'Extra gebruiker', resource: 'users', quantity: 1, amount_cents: 495, currency: 'EUR', amount_label: '€ 4,95 p/m', recurring: true },
  ],
  credits: [],
  extra_users: [],
  manage_url: `${sitePage('mijn-abonnement')}#extra-capaciteit`,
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
      <MemoryRouter initialEntries={['/abonnement/pakketten']}>
        <Routes>
          <Route path="/abonnement/pakketten" element={<PlansPage />} />
          <Route path="/abonnement" element={<p>MIJN ABONNEMENT</p>} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string, scope: ParentNode = container): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find((b) => b.textContent === label || b.getAttribute('aria-label') === label)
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
  for (const fn of Object.values(api)) fn.mockReset()
  open.mockReset()
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('PlansPage', () => {
  it('laadstatus, daarna de pakketten zoals de kaarten op de website; kiezen opent de website', async () => {
    let resolve!: (value: PlansOverview) => void
    api.plans.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    api.addons.mockResolvedValueOnce(addons)
    await mount()
    expect(text()).toContain('Pakketten laden…')

    await act(async () => resolve(plans))
    await flush()

    const cards = container.querySelectorAll('.plan-card')
    expect(cards).toHaveLength(2)
    expect(norm(cards[0].textContent)).toContain('Huidig pakket')
    expect(cards[0].textContent).toContain('€ 49,00 p/m')
    expect(cards[0].textContent).toContain('Gebruikers: 1')
    expect(cards[0].querySelector('button')).toBeNull()
    expect(cards[1].textContent).toContain('Meest gekozen')
    expect(cards[1].textContent).toContain('CSV-export')
    expect(text()).toContain('Kiezen en afrekenen gaan via de website')

    await click(button('Kies Plus op de website'))
    expect(open).toHaveBeenCalledWith(sitePage('abonnementen'))
  })

  it('open vraag 16e: de eerste zeven functies, "+N meer" klapt de rest uit en weer in', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ key: `f${i + 1}`, label: `Functie ${i + 1}` }))
    api.plans.mockResolvedValueOnce({ ...plans, plans: [{ ...plans.plans[0], features: many }, plans.plans[1]] })
    api.addons.mockResolvedValueOnce(addons)
    await mount()

    const [basic, plus] = Array.from(container.querySelectorAll<HTMLElement>('.plan-card'))
    const items = () => Array.from(basic.querySelectorAll('.plan-features li')).map((li) => li.textContent)
    expect(items()).toEqual(many.slice(0, 7).map((f) => f.label))
    const toggle = button('+3 meer', basic)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-controls')).toBe('plan-basic-features')
    expect(basic.querySelector('#plan-basic-features')).not.toBeNull()

    await click(toggle)
    expect(items()).toEqual(many.map((f) => f.label))
    expect(toggle.textContent).toBe('Minder tonen')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')

    await click(toggle)
    expect(items()).toHaveLength(7)
    expect(toggle.textContent).toBe('+3 meer')
    // Zeven of minder: geen knop.
    expect(plus.querySelector('.plan-more')).toBeNull()
  })

  it('extra capaciteit: producten met prijs; bijkopen opent het blok op de website', async () => {
    api.plans.mockResolvedValueOnce(plans)
    api.addons.mockResolvedValueOnce(addons)
    await mount()

    const section = container.querySelector<HTMLElement>('#extra-capaciteit')!
    expect(norm(section.textContent)).toContain('Extra gebruiker€ 4,95 p/m')
    await click(button('+5 analyses bijkopen op de website', section))
    expect(open).toHaveBeenCalledWith(`${sitePage('mijn-abonnement')}#extra-capaciteit`)
  })

  it('Free: de melding van de website en Upgrade abonnement; een vreemde URL wordt de vaste pagina', async () => {
    api.plans.mockResolvedValueOnce({ ...plans, manage_url: 'https://example.com/kopen' })
    api.addons.mockResolvedValueOnce({ ...addons, plan: 'free', available: false, products: [], message: 'Met Free kun je geen capaciteit bijkopen. Kies Basic, Plus of Pro om verder te gaan.' })
    await mount()

    const section = container.querySelector<HTMLElement>('#extra-capaciteit')!
    expect(section.querySelector('.alert-warning')?.textContent).toBe('Met Free kun je geen capaciteit bijkopen. Kies Basic, Plus of Pro om verder te gaan.')
    await click(button('Upgrade abonnement', section))
    expect(open).toHaveBeenCalledWith(sitePage('abonnementen'))
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: geen pakketten of prijzen, terug naar Mijn abonnement', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    await mount()

    expect(text()).toBe('MIJN ABONNEMENT')
    expect(api.plans).not.toHaveBeenCalled()
    expect(api.addons).not.toHaveBeenCalled()
  })

  it('lege status zonder pakketten', async () => {
    api.plans.mockResolvedValueOnce({ ...plans, plans: [] }).mockResolvedValueOnce(plans)
    api.addons.mockResolvedValue(addons)
    await mount()

    expect(text()).toContain('Geen pakketten')
    await click(button('Opnieuw proberen'))
    expect(container.querySelectorAll('.plan-card')).toHaveLength(2)
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.plans.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(plans)
    api.addons.mockResolvedValue(addons)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Geen verbinding met de server.')

    await click(button('Opnieuw proberen'))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelectorAll('.plan-card')).toHaveLength(2)
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.plans.mockResolvedValueOnce(plans)
    api.addons.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()

    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    expect(container.querySelector('.plan-card')).toBeNull()
  })
})
