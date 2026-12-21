import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/accessToken'
import { BASE, auth, body, expired, fakeStorage, json, mockFetch, tokenPair, url } from '../test/helpers'
import { chatApi, newChatSessionId, toHistory } from './chat'

vi.mock('../auth/secureStorage', async () => {
  const { fakeStorage } = await import('../test/helpers')
  return { getSecureStorage: () => fakeStorage.adapter }
})

beforeEach(() => {
  clearAccessToken()
  setAccessToken('hwa_old', 900)
  fakeStorage.reset('hwr_old')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const headers = (call: Parameters<typeof fetch>) => (call[1]?.headers ?? {}) as Record<string, string>

describe('chat-API', () => {
  it('POST /chat met Bearer-token, sessie en context, zonder nonce of cookies', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { answer: 'Hallo', reset_chat: false }))

    const res = await chatApi.send({ sessionId: 'app_abc', message: 'Vraag', history: [{ sender: 'user', message: 'Eerder' }] })

    expect(res.answer).toBe('Hallo')
    const call = fetchMock.mock.calls[0]
    expect(url(call)).toBe(`${BASE}/chat`)
    expect(call[1]?.method).toBe('POST')
    expect(auth(call)).toBe('Bearer hwa_old')
    expect(headers(call)['X-WP-Nonce']).toBeUndefined()
    expect(call[1]?.credentials).toBe('omit')
    expect(body(call)).toEqual({ message: 'Vraag', session_id: 'app_abc', history: [{ sender: 'user', message: 'Eerder' }] })
  })

  it('stuurt ticket_id alleen mee als er een ticket loopt', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async () => json(200, { answer: '', escalated: true, ticket_id: 5, silent: true }))

    await chatApi.send({ sessionId: 's', message: 'a', history: [], ticketId: 5 })
    await chatApi.send({ sessionId: 's', message: 'b', history: [] })

    expect(body(fetchMock.mock.calls[0]).ticket_id).toBe(5)
    expect(body(fetchMock.mock.calls[1])).not.toHaveProperty('ticket_id')
  })

  it('GET /chat/session/messages met session_id, after_id en mark_read in de query', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { ticket: null, messages: [] }))

    await chatApi.sessionMessages('app_abc', { afterId: 12, markRead: true })

    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/chat/session/messages?session_id=app_abc&after_id=12&mark_read=1`)
  })

  it('GET /chat/history geeft altijd een lijst terug', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { chats: [{ session_id: 'a' }] })).mockResolvedValueOnce(json(200, {}))

    expect(await chatApi.history()).toEqual([{ session_id: 'a' }])
    expect(await chatApi.history()).toEqual([])
  })

  it('GET /chat/history/{session_id} codeert de sessie in het pad en markeert als gelezen', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockResolvedValueOnce(json(200, { messages: [{ id: 1 }] }))

    expect(await chatApi.historySession('app_x-1')).toEqual([{ id: 1 }])
    expect(url(fetchMock.mock.calls[0])).toBe(`${BASE}/chat/history/app_x-1?mark_read=1`)
  })

  it('ververst het token bij een 401, net als de andere endpoints', async () => {
    const fetchMock = mockFetch()
    fetchMock
      .mockResolvedValueOnce(json(401, expired))
      .mockResolvedValueOnce(json(200, tokenPair(1)))
      .mockResolvedValueOnce(json(200, { chats: [] }))

    expect(await chatApi.history()).toEqual([])
    expect(auth(fetchMock.mock.calls[2])).toBe('Bearer hwa_new1')
  })
})

describe('chat-hulpfuncties', () => {
  it('newChatSessionId voldoet aan de eisen van de server en is uniek', () => {
    const a = newChatSessionId()
    const b = newChatSessionId()
    expect(a).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
    expect(a).not.toBe(b)
  })

  it('toHistory zet afzenders om, slaat lege berichten over en houdt de laatste 16', () => {
    const messages = Array.from({ length: 20 }, (_, i) => ({
      sender_type: (i % 2 ? 'ai' : 'customer') as 'ai' | 'customer',
      message: `m${i}`,
    }))
    messages.push({ sender_type: 'customer', message: '   ' })

    const history = toHistory(messages)
    expect(history).toHaveLength(16)
    expect(history[0]).toEqual({ sender: 'user', message: 'm4' })
    expect(history[15]).toEqual({ sender: 'bot', message: 'm19' })
    expect(toHistory([{ sender_type: 'staff', message: 'x' }])).toEqual([{ sender: 'staff', message: 'x' }])
  })
})
