import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteAccount, getDeletePreview } from '../api/account'
import { ApiError } from '../api/http'
import type { DeletePreviewResponse, MinimumTerm } from '../api/types'
import { endLocalSession } from '../auth/session'
import { openExternal } from '../native/openExternal'
import { me } from '../test/helpers'
import { DeleteAccountPage } from './DeleteAccountPage'

vi.mock('../api/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/account')>()),
  getDeletePreview: vi.fn(),
  deleteAccount: vi.fn(),
}))
vi.mock('../auth/authContext', async () => {
  const { me } = await import('../test/helpers')
  return { useAuth: () => ({ user: me }) }
})
vi.mock('../auth/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth/session')>()),
  endLocalSession: vi.fn(),
}))
vi.mock('../native/openExternal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../native/openExternal')>()),
  openExternal: vi.fn(),
}))

// React 19: act() in tests toestaan.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const previewMock = vi.mocked(getDeletePreview)
const deleteMock = vi.mocked(deleteAccount)

const term: MinimumTerm = {
  ends_at: '2027-09-30',
  remaining_payments: 9,
  amount_cents: 4900,
  currency: 'EUR',
  next_payment_at: '2027-01-01',
  cancellation_requested: false,
}

const canDelete: DeletePreviewResponse = {
  can_delete: true,
  blocked_reason: null,
  blocked_until: null,
  two_factor_required: false,
  minimum_term: null,
}

let container: HTMLDivElement
let root: Root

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
      <MemoryRouter initialEntries={['/account-verwijderen']}>
        <Routes>
          <Route path="/account-verwijderen" element={<DeleteAccountPage />} />
          <Route path="/account-verwijderd" element={<p>VERWIJDERD</p>} />
          <Route path="/dashboard" element={<p>DASHBOARD</p>} />
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
}

function input(name: string): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>(`input[name="${name}"]`)
}

async function type(name: string, value: string) {
  const el = input(name)
  if (!el) throw new Error(`Veld ${name} ontbreekt`)
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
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

async function fillAndSubmit() {
  await type('confirm_email', me.email)
  await type('password', 'geheim')
  await click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
  const form = container.querySelector('form')!
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

beforeEach(() => {
  previewMock.mockReset()
  deleteMock.mockReset()
  vi.mocked(endLocalSession).mockReset().mockResolvedValue(undefined)
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('DeleteAccountPage: minimumtermijn', () => {
  it('toont einddatum en opzegknop, geen formulier', async () => {
    previewMock.mockResolvedValueOnce({
      can_delete: false,
      blocked_reason: 'minimum_term_active',
      blocked_until: '2027-09-30',
      two_factor_required: false,
      minimum_term: term,
    })
    await mount()

    expect(container.textContent).toContain('minimumtermijn tot 30 september 2027')
    expect(container.textContent).toContain('Nog 9 termijnen')
    expect(input('password')).toBeNull()

    // Opzeggen kan sinds stap 11 in de app.
    const cancel = Array.from(container.querySelectorAll('a')).find((a) => a.textContent === 'Abonnement opzeggen')
    expect(cancel?.getAttribute('href')).toBe('/abonnement/opzeggen')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('al opgezegd: zegt wanneer het stopt, zonder opzegknop', async () => {
    previewMock.mockResolvedValueOnce({
      can_delete: false,
      blocked_reason: 'minimum_term_active',
      blocked_until: '2027-09-30',
      two_factor_required: false,
      minimum_term: { ...term, cancellation_requested: true },
    })
    await mount()

    expect(container.textContent).toContain('al opgezegd. Het stopt op 30 september 2027')
    expect(container.textContent).not.toContain('Abonnement opzeggen')
  })

  it('409 bij verwijderen: schakelt naar de melding', async () => {
    previewMock.mockResolvedValueOnce(canDelete)
    deleteMock.mockRejectedValueOnce(
      new ApiError(409, 'hw_account_delete_minimum_term_active', 'Minimumtermijn.', {
        deleteBlock: { reason: 'minimum_term_active', until: '2027-09-30', minimumTerm: term },
      }),
    )
    await mount()
    await fillAndSubmit()

    expect(container.textContent).toContain('minimumtermijn tot 30 september 2027')
    expect(input('password')).toBeNull()
  })

  it('beheerder: eigen melding', async () => {
    previewMock.mockResolvedValueOnce({ ...canDelete, can_delete: false, blocked_reason: 'admin' })
    await mount()
    expect(container.textContent).toContain('beheerdersaccount')
    expect(input('password')).toBeNull()
  })
})

describe('DeleteAccountPage: 2FA', () => {
  it('vraagt na de eerste stap de code en verwijdert daarna', async () => {
    previewMock.mockResolvedValueOnce({ ...canDelete, two_factor_required: true })
    deleteMock
      .mockRejectedValueOnce(new ApiError(400, 'hw_account_delete_2fa_required', 'Code gemaild.', { challengeToken: 'chal_1' }))
      .mockResolvedValueOnce(undefined)
    await mount()

    expect(container.textContent).toContain('code per e-mail')
    await fillAndSubmit()

    expect(deleteMock).toHaveBeenLastCalledWith({ password: 'geheim', confirmEmail: me.email })
    expect(container.textContent).toContain('Code gemaild.')
    expect(input('code')).not.toBeNull()

    await type('code', '123456')
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(deleteMock).toHaveBeenLastCalledWith({ password: 'geheim', confirmEmail: me.email, challengeToken: 'chal_1', code: '123456' })
    expect(container.textContent).toContain('VERWIJDERD')
    expect(endLocalSession).toHaveBeenCalled()
  })

  it('foute code: blijft op de codestap', async () => {
    previewMock.mockResolvedValueOnce(canDelete)
    deleteMock
      .mockRejectedValueOnce(new ApiError(400, 'hw_account_delete_2fa_required', 'Code gemaild.', { challengeToken: 'chal_1' }))
      .mockRejectedValueOnce(new ApiError(400, 'hw_2fa_invalid', 'Onjuist.', { restartTwoFactor: false }))
    await mount()
    await fillAndSubmit()
    await type('code', '000000')
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(container.textContent).toContain('De code klopt niet')
    expect(input('code')).not.toBeNull()
  })

  it('verlopen code: nieuwe code aanvragen stuurt geen challenge_token mee', async () => {
    previewMock.mockResolvedValueOnce(canDelete)
    deleteMock
      .mockRejectedValueOnce(new ApiError(400, 'hw_account_delete_2fa_required', 'Code gemaild.', { challengeToken: 'chal_1' }))
      .mockRejectedValueOnce(new ApiError(400, 'hw_2fa_expired', 'Vraag een nieuwe code aan.', { restartTwoFactor: true }))
      .mockRejectedValueOnce(new ApiError(400, 'hw_account_delete_2fa_required', 'Nieuwe code gemaild.', { challengeToken: 'chal_2' }))
    await mount()
    await fillAndSubmit()
    await type('code', '123456')
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(container.textContent).toContain('Vraag een nieuwe code aan.')
    expect(input('code')).toBeNull()

    await click(button('Nieuwe code aanvragen'))
    expect(deleteMock).toHaveBeenLastCalledWith({ password: 'geheim', confirmEmail: me.email })
    expect(container.textContent).toContain('Nieuwe code gemaild.')
    expect(input('code')).not.toBeNull()
  })
})

describe('DeleteAccountPage: zonder 2FA', () => {
  it('verwijdert direct en gaat naar de bevestiging', async () => {
    previewMock.mockResolvedValueOnce(canDelete)
    deleteMock.mockResolvedValueOnce(undefined)
    await mount()
    await fillAndSubmit()

    expect(deleteMock).toHaveBeenCalledWith({ password: 'geheim', confirmEmail: me.email })
    expect(container.textContent).toContain('VERWIJDERD')
  })

  it('oudere server zonder preview (404): toont toch het formulier', async () => {
    previewMock.mockRejectedValueOnce(new ApiError(404, 'rest_no_route', 'Niet gevonden.'))
    await mount()
    expect(input('password')).not.toBeNull()
  })
})
