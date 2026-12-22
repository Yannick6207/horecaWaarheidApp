/**
 * Laagste laag: één HTTP-request naar de API, en fouten als ApiError.
 * Weet niets van tokenopslag; het access token wordt meegegeven door
 * session.ts (auth-endpoints) of client.ts (alle andere endpoints).
 */
import { maskTokens } from '../auth/redact'
import { resolveApiBaseUrl } from '../config'
import { getPlatform } from '../platform'
import type { MinimumTerm, WpErrorResponse } from './types'

/**
 * Basis-URL uit VITE_API_BASE_URL (zie src/config.ts).
 * Browser in dev: relatief, de Vite-proxy stuurt het door (de CORS-regels van de API
 * staan http://localhost:5173 niet toe). Apps: volledige https-URL.
 */
export const API_BASE = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL, getPlatform(), import.meta.env.DEV)

export class ApiError extends Error {
  /** HTTP-status; 0 bij een netwerkfout. */
  readonly status: number
  /** Foutcode van de backend (bijv. hw_api_rate_limited), of network_error / http_<status>. */
  readonly code: string
  /** Alleen bij 429: seconden tot een nieuwe poging mag. */
  readonly retryAfter?: number
  /** Alleen bij fouten van /auth/two-factor: true = de gebruiker moet opnieuw inloggen. */
  readonly restartLogin?: boolean
  /** Alleen bij validatiefouten: melding per veld. */
  readonly fields?: Record<string, string>
  /** Alleen bij 400 hw_account_delete_2fa_required: meesturen met de code. */
  readonly challengeToken?: string
  /** Alleen bij 2FA-fouten van /account/delete: true = nieuwe code aanvragen. */
  readonly restartTwoFactor?: boolean
  /** Alleen bij 409 hw_account_delete_minimum_term_active. */
  readonly deleteBlock?: DeleteBlock
  /** De ruwe data van de WP-fout (bijv. existing en actions bij 409 hw_financial_duplicate). Niet tonen. */
  readonly details?: Record<string, unknown>

  constructor(status: number, code: string, message: string, extra: ApiErrorExtra = {}) {
    // Voor de zekerheid: een token mag nooit via een foutmelding uitlekken.
    super(maskTokens(message))
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfter = extra.retryAfter
    this.restartLogin = extra.restartLogin
    this.fields = extra.fields
    this.challengeToken = extra.challengeToken
    this.restartTwoFactor = extra.restartTwoFactor
    this.deleteBlock = extra.deleteBlock
    this.details = extra.details
  }
}

/** Waarom het account nu niet verwijderd kan worden (409 van /account/delete). */
export interface DeleteBlock {
  reason: string
  /** YYYY-MM-DD */
  until: string | null
  minimumTerm: MinimumTerm | null
}

export interface ApiErrorExtra {
  retryAfter?: number
  restartLogin?: boolean
  fields?: Record<string, string>
  challengeToken?: string
  restartTwoFactor?: boolean
  deleteBlock?: DeleteBlock
  details?: Record<string, unknown>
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
  /** JSON-waarde, of FormData voor een multipart-upload. */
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
  // FormData: geen Content-Type, dan zet fetch zelf multipart/form-data met de boundary.
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData
  if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`

  try {
    return await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? 'GET',
      headers,
      body: isForm ? (opts.body as FormData) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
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
  const fields = parseFields(body?.data?.fields)
  const challengeToken = typeof body?.data?.challenge_token === 'string' && body.data.challenge_token ? body.data.challenge_token : undefined
  const restartTwoFactor = typeof body?.data?.restart_two_factor === 'boolean' ? body.data.restart_two_factor : undefined
  const deleteBlock = parseDeleteBlock(body?.data)

  const details = body?.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : undefined

  return new ApiError(status, code, message, { retryAfter, restartLogin, fields, challengeToken, restartTwoFactor, deleteBlock, details })
}

/** blocked_reason, blocked_until en minimum_term uit data (409 van /account/delete). */
function parseDeleteBlock(data: WpErrorResponse['data']): DeleteBlock | undefined {
  if (typeof data?.blocked_reason !== 'string' || !data.blocked_reason) return undefined
  return {
    reason: data.blocked_reason,
    until: typeof data.blocked_until === 'string' ? data.blocked_until : null,
    minimumTerm: parseMinimumTerm(data.minimum_term),
  }
}

/** Een minimum_term-object, of null als het er niet (goed) in staat. */
export function parseMinimumTerm(raw: unknown): MinimumTerm | null {
  if (typeof raw !== 'object' || raw === null) return null
  const term = raw as Record<string, unknown>
  if (typeof term.ends_at !== 'string') return null
  return {
    ends_at: term.ends_at,
    remaining_payments: typeof term.remaining_payments === 'number' ? term.remaining_payments : 0,
    amount_cents: typeof term.amount_cents === 'number' ? term.amount_cents : 0,
    currency: typeof term.currency === 'string' ? term.currency : 'EUR',
    next_payment_at: typeof term.next_payment_at === 'string' ? term.next_payment_at : null,
    cancellation_requested: term.cancellation_requested === true,
  }
}

/** Alleen string-meldingen overnemen; tokens maskeren voor de zekerheid. */
function parseFields(raw: unknown): Record<string, string> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const fields: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value) fields[key] = maskTokens(value)
  }
  return Object.keys(fields).length ? fields : undefined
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
