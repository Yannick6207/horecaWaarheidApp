import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { subscriptionApi, type AddonsOverview, type InvoicesPage, type PaymentsPage, type SubscriptionDetails } from '../api/subscription'
import { sitePage } from '../config'
import { openExternal } from '../native/openExternal'
import { saveExport } from '../native/saveExport'
import { getPlatform } from '../platform'
import { SubscriptionPage } from './SubscriptionPage'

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

const api = vi.mocked(subscriptionApi)
const save = vi.mocked(saveExport)
const open = vi.mocked(openExternal)

const subscription: SubscriptionDetails = {
  plan: 'basic',
  name: 'Basic',
  plan_label: 'Basic',
  status: 'active',
  status_label: 'Actief',
  source: 'paid',
  source_label: 'Betaald',
  amount_cents: 6495,
  amount_label: '€ 64,95',
  period_label: '3 maanden',
  started_label: '01-12-2026',
  minimum_ends_label: '01-03-2027',
  next_payment_label: '01-01-2027',
  auto_renew: true,
  auto_renew_label: 'Actief',
  is_cancelled: false,
  active_until: null,
  active_until_label: '',
  mandate_status: '',
  mandate_status_label: '',
  can_cancel: true,
  usage: [
    {
      key: 'contract_analyses',
      label: 'Contractanalyses',
      description: 'Per maand',
      used: 4,
      limit: 5,
      extra: 2,
      remaining: 1,
      unlimited: false,
      reached: false,
      warning: true,
      percentage: 80,
      usage_text: '4 van 5 gebruikt',
      remaining_text: 'Nog 1 beschikbaar',
    },
    {
      key: 'ai_chat',
      label: 'AI-chat',
      description: '',
      used: 12,
      limit: 0,
      extra: 0,
      remaining: 0,
      unlimited: true,
      reached: false,
      warning: false,
      percentage: 0,
      usage_text: '12 gebruikt',
      remaining_text: 'Onbeperkt beschikbaar',
    },
  ],
  manage_url: sitePage('abonnementen'),
}

const payments: PaymentsPage = {
  items: [
    {
      id: 3,
      created_at: '2026-12-01T10:00:00+01:00',
      date_label: '01-12-2026 10:00',
      plan: 'basic',
      plan_name: 'Basic',
      amount_cents: 4900,
      currency: 'EUR',
      amount_label: '€ 49,00',
      discount_label: '€ 15,95',
      status: 'paid',
      status_label: 'Betaald',
      status_tone: 'paid',
      reference: 'tr_abc123',
    },
  ],
  page: 1,
  per_page: 10,
  total: 11,
  total_pages: 2,
  filters: {
    statuses: [{ key: 'paid', label: 'Betaald' }],
    plans: [{ key: 'basic', label: 'Basic' }],
  },
}

const invoices: InvoicesPage = {
  items: [
    {
      id: 7,
      invoice_number: 'HW-2026-0007',
      created_at: '2026-12-01T10:00:00+01:00',
      date_label: '01-12-2026',
      period_label: '01-12-2026 t/m 31-12-2026',
      total_cents: 4900,
      currency: 'EUR',
      amount_label: '€ 49,00',
      status: 'paid',
      status_label: 'Betaald',
      status_tone: 'paid',
    },
  ],
  page: 1,
  per_page: 10,
  total: 1,
  total_pages: 1,
  filters: { statuses: [{ key: 'paid', label: 'Betaald' }] },
}

const addons: AddonsOverview = {
  plan: 'basic',
  intro: 'Analyse-, opslag- en AI-chatbundels zijn 90 dagen geldig.',
  available: true,
  message: '',
  products: [],
  credits: [
    {
      id: 1,
      resource: 'analyses',
      label: 'Analyses',
      amount_total: 10,
      amount_remaining: 7,
      expires_at: '2027-03-01T00:00:00+01:00',
      expires_label: '01-03-2027',
      text: '7 van 10 resterend - geldig t/m 01-03-2027',
    },
  ],
  extra_users: [{ id: 4, quantity: 1, active_until: '2027-01-15T00:00:00+01:00', active_until_label: '15-01-2027', text: 'Actief t/m 15-01-2027', can_cancel: true }],
  manage_url: sitePage('mijn-abonnement') + '#extra-capaciteit',
}

const emptyPage = { items: [], page: 1, per_page: 10, total: 0, total_pages: 1 }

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
      <MemoryRouter initialEntries={[{ pathname: '/abonnement', state }]}>
        <SubscriptionPage />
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
  await flush()
}

const detail = (label: string) =>
  Array.from(container.querySelectorAll('.details > div')).find((row) => row.querySelector('dt')?.textContent === label)?.querySelector('dd')?.textContent

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset()
  save.mockReset()
  open.mockReset()
  api.payments.mockResolvedValue(payments)
  api.invoices.mockResolvedValue(invoices)
  api.addons.mockResolvedValue(addons)
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('SubscriptionPage', () => {
  it('laadstatus, daarna gegevens, verbruik, betalingen en facturen zoals op de website', async () => {
    let resolve!: (value: SubscriptionDetails) => void
    api.get.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    expect(text()).toContain('Abonnement laden…')

    await act(async () => resolve(subscription))
    await flush()

    expect(detail('Huidig abonnement')).toBe('Basic')
    expect(detail('Status')).toBe('Actief')
    expect(detail('Prijs per maand')).toBe('€ 64,95')
    expect(detail('Minimale looptijd tot')).toBe('01-03-2027')
    expect(detail('Actief tot')).toBeUndefined()
    expect(detail('Mandaatstatus')).toBeUndefined()

    const meters = container.querySelectorAll('[role="progressbar"]')
    expect(meters).toHaveLength(1) // onbeperkt: geen balk
    expect(meters[0].getAttribute('aria-valuenow')).toBe('4')
    expect(meters[0].getAttribute('aria-valuemax')).toBe('5')
    expect(text()).toContain('Nog 1 beschikbaar')
    expect(text()).toContain('4 van 5 gebruikt')
    expect(text()).toContain('80%')
    expect(text()).toContain('Extra capaciteit actief: 2')
    expect(text()).toContain('Je hebt 80% of meer van deze pakketlimiet gebruikt.')
    expect(text()).toContain('Onbeperkt')

    expect(api.payments).toHaveBeenCalledWith(1, { status: '', plan: '' }, expect.any(AbortSignal))
    expect(norm(card('betalingen').textContent)).toContain('€ 49,00')
    expect(norm(card('betalingen').textContent)).toContain('Korting: € 15,95')
    expect(card('betalingen').textContent).toContain('Referentie: tr_abc123')
    expect(card('betalingen').querySelector('.badge')?.className).toContain('tone-green')
    expect(card('betalingen').textContent).toContain('Pagina 1 van 2')

    expect(api.invoices).toHaveBeenCalledWith(1, { status: '' }, expect.any(AbortSignal))
    expect(card('facturen').textContent).toContain('HW-2026-0007')
    expect(card('facturen').textContent).toContain('01-12-2026 t/m 31-12-2026')
    expect(card('facturen').querySelector('.pagination')).toBeNull()

    expect(container.querySelector('a[href="/abonnement/opzeggen"]')?.textContent).toBe('Opzeggen')
  })

  it('browser en Tauri: Wijzigen gaat naar de pakketten; bij een bereikte limiet bijkopen en upgraden', async () => {
    const reached = { ...subscription.usage[0], reached: true, warning: false, percentage: 100 }
    api.get.mockResolvedValueOnce({ ...subscription, usage: [reached] })
    await mount()

    const links = Array.from(container.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')])
    expect(links).toContainEqual(['Wijzigen', '/abonnement/pakketten'])
    expect(links).toContainEqual(['Extra capaciteit kopen', '/abonnement/pakketten#extra-capaciteit'])
    expect(links).toContainEqual(['Upgrade abonnement', '/abonnement/pakketten'])
    expect(links).toContainEqual(['Extra capaciteit bijkopen', '/abonnement/pakketten#extra-capaciteit'])
    expect(open).not.toHaveBeenCalled()
  })

  it('bereikte limiet: geen bijkopen bij Free, geen upgrade bij Pro (zoals de website)', async () => {
    const reached = { ...subscription.usage[0], reached: true }
    api.get.mockResolvedValueOnce({ ...subscription, plan: 'free', usage: [reached] })
    await mount()
    expect(text()).toContain('Upgrade abonnement')
    expect(text()).not.toContain('Extra capaciteit kopen')
    act(() => root.unmount())
    container.remove()

    api.get.mockResolvedValueOnce({ ...subscription, plan: 'pro', usage: [reached] })
    await mount()
    expect(text()).toContain('Extra capaciteit kopen')
    expect(text()).not.toContain('Upgrade abonnement')
  })

  it.each(['capacitor-ios', 'capacitor-android'] as const)('%s: geen knoppen naar kopen of wijzigen, wel opzeggen en extra capaciteit', async (platform) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    const reached = { ...subscription.usage[0], reached: true }
    api.get.mockResolvedValueOnce({ ...subscription, usage: [reached] })
    await mount()

    expect(text()).not.toContain('Wijzigen')
    expect(text()).not.toContain('Extra capaciteit kopen')
    expect(text()).not.toContain('Upgrade abonnement')
    expect(text()).not.toContain('bijkopen')
    expect(text()).not.toMatch(/bijkopen|upgrade|kies basic/i)
    expect(container.querySelector('a[href^="/abonnement/pakketten"]')).toBeNull()
    expect(container.querySelector('a[href="/abonnement/opzeggen"]')?.textContent).toBe('Opzeggen')
    expect(card('extra-capaciteit').textContent).toContain('7 van 10 resterend - geldig t/m 01-03-2027')
    expect(button('Opzeggen', card('extra-capaciteit'))).toBeTruthy()
  })

  it('extra capaciteit: tegoed en extra gebruiker; opzeggen na bevestiging', async () => {
    api.get.mockResolvedValueOnce(subscription)
    api.cancelAddon.mockResolvedValueOnce({
      status: 'cancelled',
      message: 'De extra gebruiker is opgezegd en blijft beschikbaar tot het einde van de betaalde maand.',
      addons: { ...addons, extra_users: [{ ...addons.extra_users[0], can_cancel: false }] },
    })
    await mount()

    expect(norm(card('extra-capaciteit').textContent)).toContain('Analyses7 van 10 resterend')
    expect(card('extra-capaciteit').textContent).toContain('Actief t/m 15-01-2027')

    await click(button('Opzeggen', card('extra-capaciteit')))
    const dialog = container.querySelector<HTMLElement>('[role="alertdialog"]')!
    expect(dialog.textContent).toContain('(15-01-2027)')
    expect(document.activeElement?.textContent).toBe('Behouden')
    await click(button('Behouden', dialog))
    expect(api.cancelAddon).not.toHaveBeenCalled()

    await click(button('Opzeggen', card('extra-capaciteit')))
    await click(button('Opzeggen', container.querySelector<HTMLElement>('[role="alertdialog"]')!))

    expect(api.cancelAddon).toHaveBeenCalledWith(4, expect.any(AbortSignal))
    expect(card('extra-capaciteit').querySelector('[role="status"]')?.textContent).toContain('De extra gebruiker is opgezegd')
    expect(Array.from(card('extra-capaciteit').querySelectorAll('button')).some((b) => b.textContent === 'Opzeggen')).toBe(false)
  })

  it('extra capaciteit: fout bij opzeggen in het blok; leeg; en fout bij laden met opnieuw proberen', async () => {
    api.get.mockResolvedValueOnce(subscription)
    api.cancelAddon.mockRejectedValueOnce(new ApiError(502, 'hw_addon_cancel_failed', 'De extra gebruiker kon niet veilig worden opgezegd. Probeer het opnieuw.'))
    await mount()

    await click(button('Opzeggen', card('extra-capaciteit')))
    await click(button('Opzeggen', container.querySelector<HTMLElement>('[role="alertdialog"]')!))
    expect(card('extra-capaciteit').querySelector('[role="alert"]')?.textContent).toContain('niet veilig worden opgezegd')
    expect(button('Opzeggen', card('extra-capaciteit')).disabled).toBe(false)
    act(() => root.unmount())
    container.remove()

    api.get.mockResolvedValueOnce(subscription)
    api.addons.mockReset()
    api.addons
      .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
      .mockResolvedValueOnce({ ...addons, credits: [], extra_users: [] })
    await mount()
    expect(card('extra-capaciteit').querySelector('[role="alert"]')?.textContent).toBe('Geen verbinding met de server.')
    await click(button('Opnieuw proberen', card('extra-capaciteit')))
    expect(card('extra-capaciteit').textContent).toContain('Geen extra capaciteit actief.')
  })

  it('extra gebruiker al gestopt (409, open vraag 16c): melding en de lijst opnieuw opgehaald', async () => {
    api.get.mockResolvedValueOnce(subscription)
    api.addons.mockReset()
    api.addons.mockResolvedValueOnce(addons).mockResolvedValueOnce({ ...addons, extra_users: [{ ...addons.extra_users[0], can_cancel: false }] })
    api.cancelAddon.mockRejectedValueOnce(
      new ApiError(409, 'hw_addon_already_cancelled', 'De extra gebruiker is al opgezegd en blijft beschikbaar tot het einde van de betaalde maand.'),
    )
    await mount()

    await click(button('Opzeggen', card('extra-capaciteit')))
    await click(button('Opzeggen', container.querySelector<HTMLElement>('[role="alertdialog"]')!))

    expect(api.addons).toHaveBeenCalledTimes(2)
    expect(card('extra-capaciteit').querySelector('[role="status"]')?.textContent).toBe(
      'De extra gebruiker is al opgezegd en blijft beschikbaar tot het einde van de betaalde maand.',
    )
    expect(card('extra-capaciteit').querySelector('[role="alert"]')).toBeNull()
    expect(Array.from(card('extra-capaciteit').querySelectorAll('button')).some((b) => b.textContent === 'Opzeggen')).toBe(false)
  })

  it('opgezegd: "Actief tot", geen Opzeggen en de melding van het opzegscherm', async () => {
    api.get.mockResolvedValueOnce({ ...subscription, is_cancelled: true, can_cancel: false, active_until_label: '01-03-2027', auto_renew_label: 'Niet actief' })
    await mount({ notice: 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.' })

    expect(container.querySelector('[role="status"]')?.textContent).toBe('Je abonnement is opgezegd en blijft actief tot 01-03-2027.')
    expect(detail('Actief tot')).toBe('01-03-2027')
    expect(detail('Automatische verlenging')).toBe('Niet actief')
    expect(container.querySelector('a[href="/abonnement/opzeggen"]')).toBeNull()
  })

  it('filteren en bladeren in de betalingen; de filteropties blijven staan', async () => {
    api.get.mockResolvedValueOnce(subscription)
    await mount()

    await click(button('Volgende', card('betalingen')))
    expect(api.payments).toHaveBeenLastCalledWith(2, { status: '', plan: '' }, expect.any(AbortSignal))

    await choose(card('betalingen').querySelector<HTMLSelectElement>('[name="payments_status"]')!, 'paid')
    expect(api.payments).toHaveBeenLastCalledWith(1, { status: 'paid', plan: '' }, expect.any(AbortSignal))

    await choose(card('betalingen').querySelector<HTMLSelectElement>('[name="payments_plan"]')!, 'basic')
    expect(api.payments).toHaveBeenLastCalledWith(1, { status: 'paid', plan: 'basic' }, expect.any(AbortSignal))
    expect(card('betalingen').querySelector<HTMLSelectElement>('[name="payments_plan"]')!.value).toBe('basic')

    await choose(card('facturen').querySelector<HTMLSelectElement>('[name="invoices_status"]')!, 'paid')
    expect(api.invoices).toHaveBeenLastCalledWith(1, { status: 'paid' }, expect.any(AbortSignal))
  })

  it('factuur-PDF opslaan via saveExport', async () => {
    api.get.mockResolvedValueOnce(subscription)
    const file = { data: new ArrayBuffer(4), filename: 'HW-2026-0007.pdf', contentType: 'application/pdf' }
    api.invoicePdf.mockResolvedValueOnce(file)
    save.mockResolvedValueOnce('saved')
    await mount()

    await click(button('PDF', card('facturen')))

    expect(api.invoicePdf).toHaveBeenCalledWith(invoices.items[0], expect.any(AbortSignal))
    expect(save).toHaveBeenCalledWith(file)
    expect(card('facturen').querySelector('[role="status"]')?.textContent).toBe('Opgeslagen: HW-2026-0007.pdf')
  })

  it('factuur niet beschikbaar: melding en de knop werkt weer; na een 401 geen melding', async () => {
    api.get.mockResolvedValueOnce(subscription)
    api.invoicePdf
      .mockRejectedValueOnce(new ApiError(404, 'hw_invoice_pdf_unavailable', 'Factuur-PDF is niet beschikbaar.'))
      .mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()

    await click(button('PDF', card('facturen')))
    expect(card('facturen').querySelector('[role="alert"]')?.textContent).toBe('Factuur-PDF is niet beschikbaar.')
    expect(button('PDF', card('facturen')).disabled).toBe(false)

    await click(button('PDF', card('facturen')))
    expect(card('facturen').querySelector('.alert')).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })

  it('lege lijsten', async () => {
    api.get.mockResolvedValueOnce({ ...subscription, usage: [] })
    api.payments.mockResolvedValue({ ...emptyPage, filters: { statuses: [], plans: [] } })
    api.invoices.mockResolvedValue({ ...emptyPage, filters: { statuses: [] } })
    await mount()

    expect(card('betalingen').textContent).toContain('Nog geen betalingen gevonden.')
    expect(card('facturen').textContent).toContain('Nog geen facturen gevonden.')
    expect(text()).not.toContain('Gebruik binnen je abonnement')
  })

  it('fout in een lijst met opnieuw proberen, los van de rest', async () => {
    api.get.mockResolvedValueOnce(subscription)
    api.invoices.mockReset()
    api.invoices.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(invoices)
    await mount()

    expect(card('facturen').querySelector('[role="alert"]')?.textContent).toBe('Geen verbinding met de server.')
    expect(card('betalingen').textContent).toContain('Basic')

    await click(button('Opnieuw proberen', card('facturen')))
    expect(card('facturen').querySelector('[role="alert"]')).toBeNull()
    expect(card('facturen').textContent).toContain('HW-2026-0007')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.get.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(subscription)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')
    expect(api.payments).not.toHaveBeenCalled()

    await click(button('Opnieuw proberen'))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(detail('Status')).toBe('Actief')
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.get.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    expect(container.querySelector('.details')).toBeNull()
  })
})
