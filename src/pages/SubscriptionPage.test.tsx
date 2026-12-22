import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { subscriptionApi, type InvoicesPage, type PaymentsPage, type SubscriptionDetails } from '../api/subscription'
import { sitePage } from '../config'
import { openExternal } from '../native/openExternal'
import { saveExport } from '../native/saveExport'
import { SubscriptionPage } from './SubscriptionPage'

vi.mock('../api/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/subscription')>()),
  subscriptionApi: { get: vi.fn(), payments: vi.fn(), invoices: vi.fn(), invoicePdf: vi.fn(), cancelPreview: vi.fn(), cancel: vi.fn() },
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

  it('Wijzigen opent de abonnementenpagina van de website; een vreemde URL wordt de vaste pagina', async () => {
    api.get.mockResolvedValueOnce({ ...subscription, manage_url: 'https://example.com/abonnementen/' })
    await mount()

    await click(button('Wijzigen'))
    expect(open).toHaveBeenCalledWith(sitePage('abonnementen'))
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
