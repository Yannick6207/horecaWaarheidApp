import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  chatApi,
  newChatSessionId,
  toHistory,
  type ChatHistoryItem,
  type ChatMessage,
  type ChatSender,
  type SessionMessagesResponse,
} from '../api/chat'
import { isApiError } from '../api/http'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { formatChatTime } from '../lib/format'
import { sitePage } from '../config'
import { openExternal } from '../native/openExternal'

/** Zelfde welkomsttekst als de chat op de website (hw_ai_chat_welcome_message). */
export const WELCOME_MESSAGE = 'Hallo! Ik ben de HorecaWaarheid Assistent. Waar kan ik je vandaag mee helpen?'
/** Zelfde limiet als de server (hw_support_validate_message). */
export const MAX_MESSAGE_LENGTH = 2000
/** Zolang er een supportticket loopt: zo vaak naar nieuwe antwoorden kijken, net als de website. */
export const POLL_INTERVAL_MS = 10_000

const UPGRADE_CODES = new Set(['hw_chat_subscription_required', 'hw_chat_support_subscription_required'])

interface UiMessage {
  key: string
  sender: ChatSender
  text: string
  createdAt?: string
  /** Alleen bij eigen berichten die nog niet (goed) zijn aangekomen. */
  state?: 'pending' | 'failed'
}

type Phase = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' }

type Archive =
  | null
  | { item: ChatHistoryItem; kind: 'loading' }
  | { item: ChatHistoryItem; kind: 'error'; message: string }
  | { item: ChatHistoryItem; kind: 'ready'; messages: UiMessage[] }

let localKey = 0
const nextKey = () => `local-${++localKey}`

function fromServer(messages: ChatMessage[]): UiMessage[] {
  return messages.map((m) => ({ key: `srv-${m.id}`, sender: m.sender_type, text: m.message, createdAt: m.created_at }))
}

function activeTicketId(res: SessionMessagesResponse): number {
  return res.has_active_ticket && res.ticket ? res.ticket.id : 0
}

export function ChatPage() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [sessionId, setSessionId] = useState('')
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [ticketId, setTicketId] = useState(0)
  const [history, setHistory] = useState<ChatHistoryItem[]>([])
  const [showHistory, setShowHistory] = useState(false)
  const [archive, setArchive] = useState<Archive>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'error' | 'info'; text: string; upgrade?: boolean } | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const sendingRef = useRef(false)

  // Opstarten: het nieuwste gesprek hervatten, of een nieuw beginnen.
  useEffect(() => {
    const controller = new AbortController()
    setPhase({ kind: 'loading' })

    ;(async () => {
      const chats = await chatApi.history(controller.signal)
      setHistory(chats)
      const latest = chats[0]
      if (latest) {
        const res = await chatApi.sessionMessages(latest.session_id, { markRead: true, signal: controller.signal })
        if (!res.reset_chat) {
          setSessionId(latest.session_id)
          setMessages(fromServer(res.messages))
          setTicketId(activeTicketId(res))
          return
        }
      }
      setSessionId(newChatSessionId())
      setMessages([])
      setTicketId(0)
    })()
      .then(() => setPhase({ kind: 'ready' }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setPhase({ kind: 'error', message: isApiError(err) ? err.message : 'De chat kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  // Lopend supportticket: de server is de bron; nieuwe antwoorden ophalen.
  const refreshFromServer = useCallback(async (signal?: AbortSignal) => {
    if (!sessionId) return
    const res = await chatApi.sessionMessages(sessionId, { markRead: true, signal })
    if (sendingRef.current) return
    if (res.reset_chat) {
      setTicketId(0)
      setSessionId(newChatSessionId())
      setNotice({ tone: 'info', text: 'Dit supportgesprek is afgerond. Je volgende vraag start een nieuw gesprek.' })
      return
    }
    setMessages((current) => [...fromServer(res.messages), ...current.filter((m) => m.state === 'failed')])
    setTicketId(activeTicketId(res))
  }, [sessionId])

  useEffect(() => {
    if (!ticketId || phase.kind !== 'ready') return
    const controller = new AbortController()
    const tick = () => {
      if (document.hidden) return
      refreshFromServer(controller.signal).catch(() => {
        // Tijdelijke fout: de volgende ronde probeert het opnieuw.
      })
    }
    const timer = window.setInterval(tick, POLL_INTERVAL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [ticketId, phase.kind, refreshFromServer])

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages, archive])

  const send = useCallback(
    async (text: string, replaceKey?: string) => {
      const message = text.trim()
      if (!message || sendingRef.current) return
      sendingRef.current = true
      setSending(true)
      setNotice(null)

      const key = replaceKey ?? nextKey()
      const context = toHistory(
        messages.filter((m) => !m.state).map((m) => ({ sender_type: m.sender, message: m.text })),
      )
      setMessages((current) => [
        ...current.filter((m) => m.key !== key),
        { key, sender: 'customer', text: message, state: 'pending' },
      ])

      try {
        const res = await chatApi.send({ sessionId, message, history: context, ticketId: ticketId || undefined })
        setMessages((current) => {
          const next = current.map((m) => (m.key === key ? { ...m, state: undefined } : m))
          return res.answer ? [...next, { key: nextKey(), sender: 'ai', text: res.answer }] : next
        })
        const nextTicket = res.escalated && res.ticket_id ? res.ticket_id : res.reset_chat ? 0 : ticketId
        setTicketId(nextTicket)
        if (nextTicket && res.escalated && !res.answer) {
          setNotice({ tone: 'info', text: 'Je bericht is naar een medewerker gestuurd.' })
        }
      } catch (err) {
        if (isApiError(err) && err.status === 401) return
        setMessages((current) => current.map((m) => (m.key === key ? { ...m, state: 'failed' } : m)))
        if (isApiError(err) && UPGRADE_CODES.has(err.code)) {
          setNotice({ tone: 'error', text: err.message, upgrade: true })
        } else {
          setNotice({ tone: 'error', text: isApiError(err) ? err.message : 'Je bericht kon niet worden verstuurd.' })
        }
      } finally {
        sendingRef.current = false
        setSending(false)
      }
    },
    [messages, sessionId, ticketId],
  )

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const text = draft
    if (!text.trim()) return
    setDraft('')
    void send(text)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      handleSubmit(event)
    }
  }

  const startNewChat = () => {
    setSessionId(newChatSessionId())
    setMessages([])
    setTicketId(0)
    setNotice(null)
    setArchive(null)
    setShowHistory(false)
  }

  const openHistory = async () => {
    setShowHistory(true)
    setArchive(null)
    try {
      setHistory(await chatApi.history())
    } catch {
      // De lijst van het opstarten blijft staan.
    }
  }

  const openArchived = async (item: ChatHistoryItem) => {
    setShowHistory(false)
    if (item.session_id === sessionId) return
    setArchive({ item, kind: 'loading' })
    try {
      const archived = await chatApi.historySession(item.session_id)
      setArchive({ item, kind: 'ready', messages: fromServer(archived) })
    } catch (err) {
      if (isApiError(err) && err.status === 401) return
      setArchive({ item, kind: 'error', message: isApiError(err) ? err.message : 'Dit gesprek kon niet geladen worden.' })
    }
  }

  if (phase.kind === 'loading') {
    return (
      <main className="content">
        <FullPageSpinner label="Chat laden…" />
      </main>
    )
  }

  if (phase.kind === 'error') {
    return (
      <main className="content">
        <section className="card">
          <p className="alert alert-error" role="alert">
            {phase.message}
          </p>
          <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  return (
    <main className="chat">
      <div className="chat-header">
        <h1>{archive ? 'Eerder gesprek' : 'Assistent'}</h1>
        <div className="chat-header-actions">
          {archive ? (
            <button className="button button-secondary button-small" type="button" onClick={() => setArchive(null)}>
              Terug naar huidig gesprek
            </button>
          ) : (
            <>
              <button className="button button-secondary button-small" type="button" onClick={() => void openHistory()}>
                Eerdere gesprekken
              </button>
              <button className="button button-secondary button-small" type="button" onClick={startNewChat} disabled={sending}>
                Nieuw gesprek
              </button>
            </>
          )}
        </div>
      </div>

      {showHistory ? (
        <section className="chat-history" aria-label="Eerdere gesprekken">
          {history.length === 0 ? (
            <p className="muted">Je hebt nog geen eerdere gesprekken.</p>
          ) : (
            <ul className="list">
              {history.map((item) => (
                <li key={item.session_id}>
                  <button className="chat-history-item" type="button" onClick={() => void openArchived(item)}>
                    <span className="chat-history-title">{item.title || item.first_message || 'Gesprek'}</span>
                    <span className="muted small">
                      {item.updated_at_label}
                      {item.has_active_ticket ? ' · loopt bij support' : ''}
                    </span>
                    {item.unread_count > 0 && <span className="badge tone-red">{item.unread_count} nieuw</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button className="button button-link" type="button" onClick={() => setShowHistory(false)}>
            Sluiten
          </button>
        </section>
      ) : archive ? (
        <section className="chat-messages" aria-live="polite">
          <p className="muted small">{archive.item.updated_at_label}</p>
          {archive.kind === 'loading' && <FullPageSpinner label="Gesprek laden…" />}
          {archive.kind === 'error' && (
            <p className="alert alert-error" role="alert">
              {archive.message}
            </p>
          )}
          {archive.kind === 'ready' &&
            (archive.messages.length ? (
              archive.messages.map((m) => <Bubble key={m.key} message={m} />)
            ) : (
              <p className="muted">Dit gesprek heeft geen berichten.</p>
            ))}
          <div ref={endRef} />
        </section>
      ) : (
        <>
          {ticketId > 0 && (
            <p className="alert alert-info chat-banner">
              Je praat nu met een medewerker van Horecawaarheid. Antwoorden verschijnen hier vanzelf.
            </p>
          )}

          <section className="chat-messages" aria-live="polite" aria-label="Berichten">
            {messages.length === 0 && <Bubble message={{ key: 'welcome', sender: 'ai', text: WELCOME_MESSAGE }} />}
            {messages.map((m) => (
              <Bubble key={m.key} message={m} onRetry={m.state === 'failed' ? () => void send(m.text, m.key) : undefined} />
            ))}
            {sending && !ticketId && (
              <p className="chat-typing muted small" role="status">
                De assistent denkt na…
              </p>
            )}
            <div ref={endRef} />
          </section>

          {notice && (
            <div className={`alert ${notice.tone === 'error' ? 'alert-error' : 'alert-info'} chat-notice`} role={notice.tone === 'error' ? 'alert' : 'status'}>
              <p>{notice.text}</p>
              {notice.upgrade && (
                <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('abonnementen'))}>
                  Bekijk abonnementen op de website
                </button>
              )}
            </div>
          )}

          <form className="chat-composer" onSubmit={handleSubmit}>
            <label className="visually-hidden" htmlFor="chat-input">
              Bericht
            </label>
            <textarea
              id="chat-input"
              rows={1}
              value={draft}
              maxLength={MAX_MESSAGE_LENGTH}
              placeholder={ticketId ? 'Typ je bericht aan support…' : 'Typ je vraag…'}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending}
            />
            <button className="button button-primary" type="submit" disabled={sending || !draft.trim()}>
              Versturen
            </button>
          </form>
        </>
      )}
    </main>
  )
}

const SENDER_LABEL: Record<ChatSender, string> = { customer: 'Jij', ai: 'Assistent', staff: 'Support' }

function Bubble({ message, onRetry }: { message: UiMessage; onRetry?: () => void }) {
  const time = formatChatTime(message.createdAt)
  return (
    <div className={`chat-bubble chat-bubble-${message.sender}${message.state ? ` chat-bubble-${message.state}` : ''}`}>
      <span className="chat-bubble-meta">
        {SENDER_LABEL[message.sender] ?? 'Support'}
        {time && ` · ${time}`}
      </span>
      <p>{message.text}</p>
      {message.state === 'pending' && <span className="chat-bubble-status">Versturen…</span>}
      {message.state === 'failed' && (
        <span className="chat-bubble-status">
          Niet verstuurd.{' '}
          {onRetry && (
            <button className="button button-link" type="button" onClick={onRetry}>
              Opnieuw proberen
            </button>
          )}
        </span>
      )}
    </div>
  )
}
