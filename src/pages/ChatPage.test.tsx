import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatApi, type ChatHistoryItem, type ChatMessage } from '../api/chat'
import { ApiError } from '../api/http'
import { openExternal } from '../native/openExternal'
import { getPlatform } from '../platform'
import { ChatPage, POLL_INTERVAL_MS, WELCOME_MESSAGE } from './ChatPage'

vi.mock('../api/chat', async (importOriginal) => {
  const original = await importOriginal<typeof import('../api/chat')>()
  return {
    ...original,
    newChatSessionId: vi.fn(() => 'app_new'),
    chatApi: { send: vi.fn(), sessionMessages: vi.fn(), history: vi.fn(), historySession: vi.fn() },
  }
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

const api = vi.mocked(chatApi)

function msg(id: number, sender: ChatMessage['sender_type'], message: string, session = 'sess_old'): ChatMessage {
  return { id, ticket_id: 0, session_id: session, sender_type: sender, message, created_at: '2026-12-21 14:32:00', read_by_user: 1 }
}

function chat(session_id: string, extra: Partial<ChatHistoryItem> = {}): ChatHistoryItem {
  return {
    session_id,
    title: `Gesprek ${session_id}`,
    first_message: '',
    created_at: '',
    updated_at: '',
    updated_at_label: '21-12-2026 14:32',
    message_count: 2,
    unread_count: 0,
    ticket_id: 0,
    has_active_ticket: false,
    ...extra,
  }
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
      <MemoryRouter>
        <ChatPage />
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

async function sendText(text: string) {
  const textarea = container.querySelector('textarea')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(textarea, text)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

beforeEach(() => {
  api.send.mockReset()
  api.sessionMessages.mockReset()
  api.history.mockReset()
  api.historySession.mockReset()
  vi.mocked(openExternal).mockReset().mockResolvedValue(undefined)
  vi.mocked(getPlatform).mockReturnValue('web')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('ChatPage', () => {
  it('laadstatus, daarna welkom en een nieuwe sessie als er nog geen gesprekken zijn', async () => {
    let resolve!: (v: ChatHistoryItem[]) => void
    api.history.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    expect(container.textContent).toContain('Chat laden')

    await act(async () => resolve([]))
    await flush()
    expect(container.textContent).toContain(WELCOME_MESSAGE)

    api.send.mockResolvedValueOnce({ answer: 'Foodcost is inkoop gedeeld door omzet.' })
    await sendText('Wat is foodcost?')

    expect(api.send).toHaveBeenCalledWith({ sessionId: 'app_new', message: 'Wat is foodcost?', history: [], ticketId: undefined })
    expect(container.textContent).toContain('Wat is foodcost?')
    expect(container.textContent).toContain('Foodcost is inkoop gedeeld door omzet.')
  })

  it('hervat het nieuwste gesprek en stuurt de eerdere berichten als context mee', async () => {
    api.history.mockResolvedValueOnce([chat('sess_old')])
    api.sessionMessages.mockResolvedValueOnce({ ticket: null, messages: [msg(1, 'customer', 'Vraag 1'), msg(2, 'ai', 'Antwoord 1')] })
    await mount()

    expect(api.sessionMessages).toHaveBeenCalledWith('sess_old', expect.objectContaining({ markRead: true }))
    expect(container.textContent).toContain('Antwoord 1')
    expect(container.textContent).not.toContain(WELCOME_MESSAGE)

    api.send.mockResolvedValueOnce({ answer: 'Antwoord 2' })
    await sendText('Vraag 2')
    expect(api.send).toHaveBeenCalledWith({
      sessionId: 'sess_old',
      message: 'Vraag 2',
      history: [
        { sender: 'user', message: 'Vraag 1' },
        { sender: 'bot', message: 'Antwoord 1' },
      ],
      ticketId: undefined,
    })
  })

  it('start een nieuwe sessie als de server het oude gesprek reset', async () => {
    api.history.mockResolvedValueOnce([chat('sess_old')])
    api.sessionMessages.mockResolvedValueOnce({ ticket: null, messages: [], reset_chat: true })
    await mount()

    api.send.mockResolvedValueOnce({ answer: 'Ok' })
    await sendText('Hoi')
    expect(api.send.mock.calls[0][0].sessionId).toBe('app_new')
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.history.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.'))
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    api.history.mockResolvedValueOnce([])
    await click(button('Opnieuw proberen'))
    expect(container.textContent).toContain(WELCOME_MESSAGE)
  })

  it('mislukt bericht blijft staan en kan opnieuw verstuurd worden', async () => {
    api.history.mockResolvedValueOnce([])
    await mount()

    api.send.mockRejectedValueOnce(new ApiError(429, 'hw_chat_rate_limited', 'Je stuurt te snel berichten.'))
    await sendText('Hallo')
    expect(container.textContent).toContain('Niet verstuurd')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Je stuurt te snel berichten.')

    api.send.mockResolvedValueOnce({ answer: 'Daar ben ik' })
    await click(button('Opnieuw proberen'))
    expect(api.send).toHaveBeenCalledTimes(2)
    expect(container.textContent).not.toContain('Niet verstuurd')
    expect(container.textContent).toContain('Daar ben ik')
    expect(container.textContent?.match(/Hallo/g)).toHaveLength(1)
  })

  it('zonder chatabonnement: melding met link naar de abonnementen op de website', async () => {
    api.history.mockResolvedValueOnce([])
    await mount()

    api.send.mockRejectedValueOnce(new ApiError(403, 'hw_chat_subscription_required', 'Beschikbaar vanaf Basic'))
    await sendText('Hallo')
    expect(container.querySelector('.chat-notice')?.textContent).toContain('Beschikbaar vanaf Basic')
    await click(button('Bekijk abonnementen op de website'))
    expect(openExternal).toHaveBeenCalledWith('https://horecawaarheid.nl/abonnementen/')
  })

  it('chatlimiet: de melding van de server', async () => {
    api.history.mockResolvedValueOnce([])
    await mount()

    api.send.mockRejectedValueOnce(new ApiError(403, 'hw_chat_monthly_limit_reached', 'Je AI-chatlimiet voor deze maand is bereikt. Upgrade je abonnement voor meer berichten.'))
    await sendText('Hallo')
    expect(container.querySelector('.chat-notice')?.textContent).toBe('Je AI-chatlimiet voor deze maand is bereikt. Upgrade je abonnement voor meer berichten.')
  })

  it.each([
    ['capacitor-ios', 'hw_chat_subscription_required', 'Beschikbaar vanaf Basic', 'Dit zit niet in je huidige abonnement, wel in een groter abonnement.'],
    ['capacitor-android', 'hw_chat_support_subscription_required', 'Beschikbaar vanaf Basic', 'Dit zit niet in je huidige abonnement, wel in een groter abonnement.'],
    ['capacitor-ios', 'hw_chat_monthly_limit_reached', 'Je AI-chatlimiet voor deze maand is bereikt. Upgrade je abonnement voor meer berichten.', 'Je AI-chatlimiet voor deze maand is bereikt. Met een groter abonnement kun je meer berichten sturen.'],
    ['capacitor-android', 'hw_chat_monthly_limit_reached', 'Je AI-chatlimiet voor deze maand is bereikt. Upgrade je abonnement voor meer berichten.', 'Je AI-chatlimiet voor deze maand is bereikt. Met een groter abonnement kun je meer berichten sturen.'],
  ] as const)('%s, %s: melding over een groter abonnement, zonder knop (open vraag 16d)', async (platform, code, message, neutral) => {
    vi.mocked(getPlatform).mockReturnValue(platform)
    api.history.mockResolvedValueOnce([])
    await mount()

    api.send.mockRejectedValueOnce(new ApiError(403, code, message))
    await sendText('Hallo')
    const notice = container.querySelector('.chat-notice')!
    expect(notice.textContent).toBe(neutral)
    expect(notice.querySelector('button')).toBeNull()
  })

  it('na escalatie: banner, ticket_id bij het volgende bericht en nieuwe antwoorden via polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.history.mockResolvedValueOnce([])
    await mount()

    api.send.mockResolvedValueOnce({ answer: 'Ik heb een supportticket aangemaakt.', escalated: true, ticket_id: 42 })
    await sendText('Ik wil een medewerker')
    expect(container.textContent).toContain('Je praat nu met een medewerker')

    api.sessionMessages.mockResolvedValueOnce({
      ticket: { id: 42, status: 'open', status_label: 'Open' },
      has_active_ticket: true,
      messages: [msg(10, 'customer', 'Ik wil een medewerker', 'app_new'), msg(11, 'staff', 'Hoi, ik help je verder.', 'app_new')],
    })
    await act(async () => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS)
    })
    await flush()
    expect(container.textContent).toContain('Hoi, ik help je verder.')
    expect(container.textContent).toContain('Support')

    api.send.mockResolvedValueOnce({ answer: '', escalated: true, ticket_id: 42, silent: true })
    await sendText('Dank je')
    expect(api.send.mock.calls[1][0].ticketId).toBe(42)
  })

  it('afgerond ticket tijdens polling: melding en een nieuwe sessie', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.history.mockResolvedValueOnce([chat('sess_old', { has_active_ticket: true, ticket_id: 42 })])
    api.sessionMessages.mockResolvedValueOnce({
      ticket: { id: 42, status: 'open', status_label: 'Open' },
      has_active_ticket: true,
      messages: [msg(1, 'staff', 'We kijken ernaar.')],
    })
    await mount()
    expect(container.textContent).toContain('Je praat nu met een medewerker')

    api.sessionMessages.mockResolvedValueOnce({ ticket: null, messages: [], reset_chat: true })
    await act(async () => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS)
    })
    await flush()
    expect(container.textContent).toContain('Dit supportgesprek is afgerond')
    expect(container.textContent).not.toContain('Je praat nu met een medewerker')

    api.send.mockResolvedValueOnce({ answer: 'Ok' })
    await sendText('Nieuwe vraag')
    expect(api.send.mock.calls[0][0]).toMatchObject({ sessionId: 'app_new', ticketId: undefined })
  })

  it('pollt niet zonder ticket', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.history.mockResolvedValueOnce([])
    await mount()
    await act(async () => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS * 3)
    })
    expect(api.sessionMessages).not.toHaveBeenCalled()
  })

  it('eerdere gesprekken: lijst, alleen-lezen weergave en terug', async () => {
    api.history.mockResolvedValueOnce([chat('sess_new')]).mockResolvedValueOnce([chat('sess_new'), chat('sess_older', { unread_count: 2 })])
    api.sessionMessages.mockResolvedValueOnce({ ticket: null, messages: [msg(1, 'ai', 'Huidig antwoord', 'sess_new')] })
    await mount()

    await click(button('Eerdere gesprekken'))
    expect(container.textContent).toContain('Gesprek sess_older')
    expect(container.textContent).toContain('2 nieuw')

    api.historySession.mockResolvedValueOnce([msg(5, 'customer', 'Oude vraag', 'sess_older')])
    await click(button('Gesprek sess_older'))
    expect(api.historySession).toHaveBeenCalledWith('sess_older')
    expect(container.textContent).toContain('Oude vraag')
    expect(container.querySelector('textarea')).toBeNull()

    await click(button('Terug naar huidig gesprek'))
    expect(container.textContent).toContain('Huidig antwoord')
    expect(container.querySelector('textarea')).not.toBeNull()
  })

  it('lege geschiedenis', async () => {
    api.history.mockResolvedValue([])
    await mount()
    await click(button('Eerdere gesprekken'))
    expect(container.textContent).toContain('Je hebt nog geen eerdere gesprekken.')
  })
})
