import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { formatSiteDateTime, supportApi, type SupportTicket, type SupportTicketDetail } from '../api/support'
import { ChatOrSupport, RequirePermission } from '../components/RequirePermission'
import { SupportTicketPage } from './SupportTicketPage'

const auth = vi.hoisted(() => ({ user: null as unknown }))

vi.mock('../auth/authContext', () => ({ useAuth: () => ({ user: auth.user }) }))
vi.mock('../api/support', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/support')>()),
  supportApi: { ticket: vi.fn(), accept: vi.fn(), close: vi.fn(), reply: vi.fn(), note: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(supportApi)
const STAFF_ID = 7
const staff = { id: STAFF_ID, email: 'mw@example.nl', display_name: 'Medewerker', two_factor_enabled: false, role: 'staff', permissions: { support: true, support_customers: true, notes: false } }
const customer = { ...staff, id: 9, role: 'customer', permissions: { support: false, support_customers: false, notes: false } }

const baseTicket: SupportTicket = {
  id: 42,
  user_id: 9,
  assigned_to: 0,
  assigned_name: '',
  assigned_email: '',
  customer_name: 'Klant',
  customer_email: 'klant@example.nl',
  company_name: 'Cafe',
  subject: 'Vraag over factuur',
  status: 'nieuw',
  status_label: 'Nieuw',
  priority: 'middel',
  source: 'ai_chat',
  last_message: 'Hallo',
  last_customer_message_at: '2026-12-23 10:00:00',
  created_at: '2026-12-23 10:00:00',
  updated_at: '2026-12-23 10:00:00',
}

const detail = (ticket: Partial<SupportTicket> = {}): SupportTicketDetail => ({
  ticket: { ...baseTicket, ...ticket },
  messages: [
    { id: 1, ticket_id: 42, user_id: 9, sender_type: 'customer', message: 'Hallo, ik heb een vraag.', created_at: '2026-12-23 10:00:00' },
    { id: 2, ticket_id: 42, user_id: 7, sender_type: 'internal', message: 'Geheim', created_at: '2026-12-23 10:01:00' },
  ],
  customer: null,
  technical: [],
  audit: [],
})

let container: HTMLDivElement
let root: Root

async function mount(path = '/support/tickets/42') {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<RequirePermission permission="support" />}>
            <Route path="/support/tickets/:id" element={<SupportTicketPage />} />
          </Route>
          <Route
            path="/chat"
            element={
              <ChatOrSupport>
                <p>Assistent</p>
              </ChatOrSupport>
            }
          />
          <Route path="/support" element={<p>Supportpaneel</p>} />
          <Route path="/dashboard" element={<p>Dashboard</p>} />
        </Routes>
      </MemoryRouter>,
    )
  })
}

const button = (label: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)

beforeEach(() => {
  auth.user = staff
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

describe('SupportTicketPage', () => {
  it('niet opgepakt: Beantwoorden pakt het ticket op, daarna kan de medewerker antwoorden', async () => {
    api.ticket.mockResolvedValue(detail())
    api.accept.mockResolvedValue(detail({ assigned_to: STAFF_ID, status: 'in_behandeling', status_label: 'In behandeling' }))
    api.reply.mockResolvedValue(detail({ assigned_to: STAFF_ID, status: 'wacht_op_klant', status_label: 'Wachten op klant' }))
    await mount()

    expect(api.ticket).toHaveBeenCalledWith(42, expect.anything())
    expect(container.querySelector('#support-reply')).toBeNull()
    expect(container.textContent).toContain('Interne notitie')

    await act(async () => button('Beantwoorden')!.click())
    expect(api.accept).toHaveBeenCalledWith(42)

    const textarea = container.querySelector<HTMLTextAreaElement>('#support-reply')!
    expect(textarea).not.toBeNull()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(textarea, 'Ik kijk even mee.')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => textarea.form!.requestSubmit())
    expect(api.reply).toHaveBeenCalledWith(42, 'Ik kijk even mee.')
  })

  it('bij een andere medewerker: melding, geen antwoordveld en geen Afronden', async () => {
    api.ticket.mockResolvedValue(detail({ assigned_to: 99, assigned_name: 'Collega', status: 'in_behandeling', status_label: 'In behandeling' }))
    await mount()

    expect(container.textContent).toContain('aan een andere medewerker toegewezen')
    expect(container.querySelector('#support-reply')).toBeNull()
    expect(button('Afronden')).toBeUndefined()
    expect(button('Beantwoorden')).toBeUndefined()
  })

  it('bedrijfsverificatie: geen Afronden in de app, wel een verwijzing naar de website', async () => {
    api.ticket.mockResolvedValue(detail({ source: 'registration_verification' }))
    await mount()

    expect(container.textContent).toContain('rond je af op de website')
    expect(button('Afronden')).toBeUndefined()
  })

  it('toont de foutmelding van de server bij afronden', async () => {
    api.ticket.mockResolvedValue(detail({ assigned_to: STAFF_ID, status: 'in_behandeling', status_label: 'In behandeling' }))
    api.close.mockRejectedValue(new ApiError(403, 'hw_support_assigned_to_other', 'Alleen de toegewezen medewerker kan dit ticket afronden.'))
    await mount()

    await act(async () => button('Afronden')!.click())
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Alleen de toegewezen medewerker kan dit ticket afronden.')
  })
})

describe('toegang', () => {
  it('een klant gaat van /support naar het dashboard', async () => {
    auth.user = customer
    await mount()
    expect(container.textContent).toBe('Dashboard')
    expect(api.ticket).not.toHaveBeenCalled()
  })

  it('een medewerker gaat van de assistent naar het supportpaneel; een klant niet', async () => {
    await mount('/chat')
    expect(container.textContent).toBe('Supportpaneel')
    act(() => root.unmount())
    container.remove()

    auth.user = customer
    await mount('/chat')
    expect(container.textContent).toBe('Assistent')
  })

  it('formatSiteDateTime zet sitetijd om naar dd-mm-jjjj uu:mm', () => {
    expect(formatSiteDateTime('2026-12-23 14:05:00')).toBe('23-12-2026 14:05')
    expect(formatSiteDateTime('')).toBe('')
  })
})
