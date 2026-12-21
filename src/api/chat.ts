/**
 * AI-chat en supportgesprekken. Endpoints (plugin):
 * - includes/ai-chat.php                 POST /chat
 * - includes/support/rest-routes.php     GET  /chat/history, /chat/history/{session_id}, /chat/session/messages
 *
 * Alle routes werken met het Bearer-token; geen nonce. De server koppelt een
 * sessie-id aan de eerste gebruiker die hem gebruikt, dus een id van een ander
 * levert nooit berichten op.
 */
import { apiRequest } from './client'

/** Zoals de databasekolom sender_type; system en internal filtert de server al weg. */
export type ChatSender = 'customer' | 'ai' | 'staff'

export interface ChatMessage {
  id: number
  ticket_id: number
  session_id: string
  sender_type: ChatSender
  message: string
  /** MySQL-datum in de tijdzone van de site, bijv. "2026-12-21 14:32:00". */
  created_at: string
  read_by_user: 0 | 1
}

export interface ChatTicket {
  id: number
  status: string
  status_label: string
}

export interface SessionMessagesResponse {
  ticket: ChatTicket | null
  messages: ChatMessage[]
  has_active_ticket?: boolean
  is_escalated?: boolean
  has_messages?: boolean
  /** True: het ticket is afgesloten of de sessie hoort niet bij deze gebruiker. Begin opnieuw. */
  reset_chat?: boolean
}

export interface ChatHistoryItem {
  session_id: string
  title: string
  first_message: string
  created_at: string
  updated_at: string
  updated_at_label: string
  message_count: number
  unread_count: number
  ticket_id: number
  has_active_ticket: boolean
}

export interface SendChatResponse {
  /** Antwoord van de assistent; leeg als het bericht naar een medewerker ging. */
  answer: string
  reset_chat?: boolean
  escalated?: boolean
  ticket_id?: number
  /** True: het bericht is bij het bestaande ticket gezet, er komt geen antwoord van de assistent. */
  silent?: boolean
  has_active_ticket?: boolean
}

/** Eén eerder bericht voor de context van de assistent (max. 16, zie hw_ai_chat_sanitize_history). */
export interface ChatHistoryEntry {
  sender: 'user' | 'bot' | 'staff'
  message: string
}

const HISTORY_LIMIT = 16

/** Een nieuwe sessie-id: alleen [a-zA-Z0-9_-] en korter dan 64 tekens, zoals de server eist. */
export function newChatSessionId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return `app_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** Berichten omzetten naar de context die /chat verwacht. */
export function toHistory(messages: Array<Pick<ChatMessage, 'sender_type' | 'message'>>): ChatHistoryEntry[] {
  return messages
    .filter((m) => m.message.trim() !== '')
    .slice(-HISTORY_LIMIT)
    .map((m) => ({ sender: m.sender_type === 'customer' ? 'user' : m.sender_type === 'ai' ? 'bot' : 'staff', message: m.message }))
}

export const chatApi = {
  /** POST /chat: een vraag aan de assistent, of een bericht aan support als er een ticket loopt. */
  send(input: { sessionId: string; message: string; history: ChatHistoryEntry[]; ticketId?: number }): Promise<SendChatResponse> {
    const body: Record<string, unknown> = {
      message: input.message,
      session_id: input.sessionId,
      history: input.history,
    }
    if (input.ticketId) body.ticket_id = input.ticketId
    return apiRequest<SendChatResponse>('/chat', { method: 'POST', body })
  },

  /** GET /chat/session/messages: berichten van de huidige sessie, met ticketstatus. */
  sessionMessages(sessionId: string, opts: { afterId?: number; markRead?: boolean; signal?: AbortSignal } = {}): Promise<SessionMessagesResponse> {
    return apiRequest<SessionMessagesResponse>('/chat/session/messages', {
      query: {
        session_id: sessionId,
        after_id: opts.afterId || undefined,
        mark_read: opts.markRead ? 1 : undefined,
      },
      signal: opts.signal,
    })
  },

  /** GET /chat/history: eigen gesprekken, nieuwste eerst (max. 50). */
  async history(signal?: AbortSignal): Promise<ChatHistoryItem[]> {
    const data = await apiRequest<{ chats?: ChatHistoryItem[] } | null>('/chat/history', { signal })
    return Array.isArray(data?.chats) ? data.chats : []
  },

  /**
   * GET /chat/history/{session_id}: één eerder gesprek, alleen lezen. Anders dan
   * sessionMessages() ruimt dit een afgesloten ticket niet op. 404 bij een
   * onbekende sessie of een sessie van iemand anders.
   */
  async historySession(sessionId: string, signal?: AbortSignal): Promise<ChatMessage[]> {
    const data = await apiRequest<{ messages?: ChatMessage[] } | null>(`/chat/history/${encodeURIComponent(sessionId)}`, {
      query: { mark_read: 1 },
      signal,
    })
    return Array.isArray(data?.messages) ? data.messages : []
  },
}
