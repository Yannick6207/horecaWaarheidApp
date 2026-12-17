/**
 * Laagste laag: één HTTP-request naar de API, en fouten als ApiError.
 * Weet niets van tokenopslag; het access token wordt meegegeven door
 * session.ts (auth-endpoints) of client.ts (alle andere endpoints).
 */
import { maskTokens } from '../auth/redact'
import type { WpErrorResponse } from './types'

const RELATIVE_BASE = '/wp-json/horecawaarheid/v1'

/**
 * Dev: altijd relatief, zodat de Vite-proxy het doorstuurt (de CORS-regels van
 * de API staan http://localhost:5173 niet toe).
 * Productie/native: VITE_API_BASE, bijv. https://dev.horecawaarheid.nl/wp-json/horecawaarheid/v1.
 */
export const API_BASE = (import.meta.env.DEV ? RELATIVE_BASE : import.meta.env.VITE_API_BASE || RELATIVE_BASE).replace(
  /\/+$/,
  '',
)

/** Naam van dit apparaat, zichtbaar bij de sessies in WordPress. */
export const DEVICE_NAME = 'Webbrowser'

export class ApiError extends Error {
  /** HTTP-status; 0 bij een netwerkfout. */
  readonly status: number
  /** Foutcode van de backend (bijv. hw_api_rate_limited), of network_error / http_<status>. */
  readonly code: string
  /** Alleen bij 429: seconden tot een nieuwe poging mag. */
  readonly retryAfter?: number
  /** Alleen bij fouten van /auth/two-factor: true = de gebruiker moet opnieuw inloggen. */
  readonly restartLogin?: boolean

  constructor(
    status: number,
    code: string,
    message: string,
    extra: { retryAfter?: number; restartLogin?: boolean } = {},
  ) {
    // Voor de zekerheid: een token mag nooit via een foutmelding uitlekken.
    super(maskTokens(message))
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfter = extra.retryAfter
    this.restartLogin = extra.restartLogin
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/**
 * True als de server de sessie heeft afgewezen (4xx, behalve 429).
 * Netwerkfouten (0), 429 en 5xx zijn tijdelijk: dan blijven de tokens staan.
 */
export function isSessionRejected(error: unknown): boolean {
  return isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 429
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  query?: Record<string, string | number | undefined>
  signal?: AbortSignal
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.set(key, String(value))
  }
  const qs = params.toString()
  return `${API_BASE}${path}${qs ? `?${qs}` : ''}`
}

/** Eén request. Tokens gaan alleen in de Authorization-header of de JSON-body, nooit in de URL. */
export async function send(path: string, opts: RequestOptions, accessToken: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`

  try {
    return await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      credentials: 'omit', // geen cookies: de API werkt alleen met Bearer-tokens
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, 'network_error', 'Geen verbinding met de server. Controleer je internetverbinding.')
  }
}

/** Leest de body; gooit een ApiError bij een niet-2xx-status. */
export async function parse<T>(response: Response): Promise<T> {
  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  if (response.ok) return data as T
  throw toApiError(response, data)
}

function toApiError(response: Response, data: unknown): ApiError {
  const body = isWpError(data) ? data : null
  const status = response.status
  const code = body?.code ?? `http_${status}`
  const message = body?.message || defaultMessage(status)

  let retryAfter: number | undefined
  if (status === 429) {
    retryAfter = parseRetryAfter(response.headers.get('Retry-After'))
    if (retryAfter === undefined && typeof body?.data?.retry_after === 'number') {
      retryAfter = body.data.retry_after
    }
  }

  const restartLogin = typeof body?.data?.restart_login === 'boolean' ? body.data.restart_login : undefined

  return new ApiError(status, code, message, { retryAfter, restartLogin })
}

function isWpError(data: unknown): data is WpErrorResponse {
  return typeof data === 'object' && data !== null && typeof (data as WpErrorResponse).code === 'string'
}

/** Retry-After is óf een aantal seconden, óf een HTTP-datum. */
export function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return undefined
  return Math.max(0, Math.ceil((date - Date.now()) / 1000))
}

function defaultMessage(status: number): string {
  if (status === 401) return 'Log in om verder te gaan.'
  if (status === 403) return 'Je hebt geen toegang.'
  if (status === 404) return 'Niet gevonden.'
  if (status === 429) return 'Te veel verzoeken. Probeer het later opnieuw.'
  if (status >= 500) return 'Er ging iets mis op de server. Probeer het later opnieuw.'
  return 'Er ging iets mis. Probeer het opnieuw.'
}
