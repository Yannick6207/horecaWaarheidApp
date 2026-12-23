import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { subscriptionApi, type CancelPreview, type SubscriptionDetails } from '../api/subscription'
import { CancelSubscriptionPage } from './CancelSubscriptionPage'

vi.mock('../api/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/subscription')>()),
  subscriptionApi: { get: vi.fn(), payments: vi.fn(), invoices: vi.fn(), invoicePdf: vi.fn(), cancelPreview: vi.fn(), cancel: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(subscriptionApi)

const reasons = [
  { key: 'too_expensive', label: 'Te duur' },
  { key: 'not_using', label: 'Ik gebruik het te weinig' },
  { key: 'other', label: 'Andere reden' },
]

const preview: CancelPreview = {
  cancellable: true,
  name: 'Basic',
  amount_label: '€ 64,95',
  started_label: '01-12-2026',
  effective_at: '2027-03-01T00:00:00+01:00',
  effective_at_label: '01-03-2027',
  remaining_payments: 2,
  reasons,
  confirmation: {
    title: 'Weet je zeker dat je je abonnement wilt opzeggen?',
    text: 'Je Basic-abonnement wordt niet meer verlengd. Je behoudt toegang tot de functies van je huidige abonnement tot 01-03-2027.',
    payments: 'Er staan binnen je gekozen abonnementsperiode nog 2 maandelijkse afschrijvingen gepland.',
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

function SubscriptionStub() {
  const location = useLocation()
  return <p data-testid="abonnement">{(location.state as { notice?: string } | null)?.notice ?? 'geen melding'}</p>
}

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/abonnement/opzeggen']}>
        <Routes>
          <Route path="/abonnement/opzeggen" element={<CancelSubscriptionPage />} />
          <Route path="/abonnement" element={<SubscriptionStub />} />
        </Routes>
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

const dialog = () => container.querySelector<HTMLElement>('[role="alertdialog"]')
const field = <T extends HTMLElement>(name: string) => container.querySelector<T>(`[name="${name}"]`)!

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

async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submit() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

async function fillAndConfirm() {
  await choose(field<HTMLSelectElement>('reason'), 'not_using')
  await submit()
  await click(button('Abonnement opzeggen', dialog()!))
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('CancelSubscriptionPage', () => {
  it('laadstatus, daarna de gegevens en de zes redenen van de website', async () => {
    let resolve!: (value: CancelPreview) => void
    api.cancelPreview.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    expect(text()).toContain('Laden…')

    await act(async () => resolve(preview))
    await flush()

    expect(text()).toContain('Basic')
    expect(text()).toContain('€ 64,95')
    expect(norm(container.querySelector('.details')?.textContent)).toContain('Actief tot01-03-2027')
    const options = Array.from(field<HTMLSelectElement>('reason').options).map((o) => o.textContent)
    expect(options).toEqual(['Selecteer een reden', 'Te duur', 'Ik gebruik het te weinig', 'Andere reden'])
    expect(dialog()).toBeNull()
  })

  it('zonder reden de melding van de website en geen bevestigingsvraag', async () => {
    api.cancelPreview.mockResolvedValueOnce(preview)
    await mount()

    await submit()

    expect(container.querySelector('.field-error')?.textContent).toBe('Selecteer een reden voor je opzegging.')
    expect(dialog()).toBeNull()
    expect(api.cancel).not.toHaveBeenCalled()
  })

  it('bevestigingsvraag met de teksten van de server; behouden sluit hem zonder op te zeggen', async () => {
    api.cancelPreview.mockResolvedValueOnce(preview)
    await mount()

    await choose(field<HTMLSelectElement>('reason'), 'too_expensive')
    await submit()

    expect(dialog()?.querySelector('h2')?.textContent).toBe(preview.confirmation.title)
    expect(dialog()?.textContent).toContain('tot 01-03-2027')
    expect(dialog()?.textContent).toContain('nog 2 maandelijkse afschrijvingen')
    expect(document.activeElement?.textContent).toBe('Abonnement behouden')

    await click(button('Abonnement behouden', dialog()!))
    expect(dialog()).toBeNull()
    expect(api.cancel).not.toHaveBeenCalled()
  })

  it('opzeggen stuurt reden en toelichting en gaat terug naar Mijn abonnement met de melding', async () => {
    api.cancelPreview.mockResolvedValueOnce(preview)
    api.cancel.mockResolvedValueOnce({
      status: 'cancelled',
      effective_at: preview.effective_at,
      effective_at_label: '01-03-2027',
      message: 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.',
      subscription: {} as SubscriptionDetails,
    })
    await mount()

    await type(field<HTMLTextAreaElement>('note'), 'Even\npauze')
    await fillAndConfirm()

    expect(api.cancel).toHaveBeenCalledWith({ reason: 'not_using', note: 'Even\npauze' }, expect.any(AbortSignal))
    expect(container.querySelector('[data-testid="abonnement"]')?.textContent).toBe('Je abonnement is opgezegd en blijft actief tot 01-03-2027.')
  })

  it('400 van de server toont de veldfout', async () => {
    api.cancelPreview.mockResolvedValueOnce(preview)
    api.cancel.mockRejectedValueOnce(
      new ApiError(400, 'hw_cancel_reason_required', 'Selecteer een reden voor je opzegging.', { fields: { reason: 'Selecteer een reden voor je opzegging.' } }),
    )
    await mount()

    await fillAndConfirm()

    expect(container.querySelector('.field-error')?.textContent).toBe('Selecteer een reden voor je opzegging.')
  })

  it('409 (intussen al opgezegd): de melding van de server in plaats van het formulier, daarna opnieuw opgehaald', async () => {
    const message = 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.'
    api.cancelPreview.mockResolvedValueOnce(preview).mockResolvedValueOnce({ cancellable: false, already_cancelled: true, message, reasons })
    api.cancel.mockRejectedValueOnce(new ApiError(409, 'hw_subscription_not_cancellable', message))
    await mount()

    await fillAndConfirm()

    expect(container.querySelector('form')).toBeNull()
    expect(api.cancelPreview).toHaveBeenCalledTimes(2)
    expect(container.querySelector('.alert-success')?.textContent).toBe(message)
  })

  it('al opgezegd (open vraag 15b): melding met einddatum, geen formulier en geen "Opnieuw proberen"', async () => {
    api.cancelPreview.mockResolvedValueOnce({ cancellable: false, already_cancelled: true, message: 'Je abonnement is opgezegd en blijft actief tot 01-03-2027.', reasons })
    await mount()

    expect(container.querySelector('.alert-success')?.textContent).toBe('Je abonnement is opgezegd en blijft actief tot 01-03-2027.')
    expect(container.querySelector('.alert-warning')).toBeNull()
    expect(container.querySelector('form')).toBeNull()
    expect(Array.from(container.querySelectorAll('button')).some((b) => b.textContent === 'Opnieuw proberen')).toBe(false)
    expect(Array.from(container.querySelectorAll('a')).some((a) => a.textContent === 'Naar Mijn abonnement')).toBe(true)
  })

  it('fout van de betaalprovider: melding en de knop werkt weer', async () => {
    api.cancelPreview.mockResolvedValueOnce(preview)
    api.cancel.mockRejectedValueOnce(new ApiError(502, 'hw_cancel_provider_failed', 'De automatische incasso kon niet bij de betaalprovider worden gestopt.'))
    await mount()

    await fillAndConfirm()

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('betaalprovider')
    expect(button('Abonnement opzeggen').disabled).toBe(false)
  })

  it('niet opzegbaar: de melding van de server en een link terug', async () => {
    api.cancelPreview
      .mockResolvedValueOnce({ cancellable: false, already_cancelled: false, message: 'Er is geen actief betaald abonnement om op te zeggen.', reasons })
      .mockResolvedValueOnce(preview)
    await mount()

    expect(container.querySelector('.alert-warning')?.textContent).toBe('Er is geen actief betaald abonnement om op te zeggen.')
    expect(container.querySelector('form')).toBeNull()
    expect(Array.from(container.querySelectorAll('a')).some((a) => a.textContent === 'Naar Mijn abonnement')).toBe(true)

    await click(button('Opnieuw proberen'))
    expect(container.querySelector('form')).not.toBeNull()
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.cancelPreview.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(preview)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('form')).not.toBeNull()
  })

  it('na een 401 niets tonen, ook niet bij opzeggen', async () => {
    api.cancelPreview.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    act(() => root.unmount())
    container.remove()

    api.cancelPreview.mockResolvedValueOnce(preview)
    api.cancel.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    await fillAndConfirm()
    expect(container.querySelector('.alert')).toBeNull()
    expect(container.querySelector('.field-error')).toBeNull()
  })
})
