/**
 * Eén plek waar alle API-requests doorheen gaan.
 *
 * - Stuurt het access token mee als `Authorization: Bearer <token>`.
 * - Bij een 401 op een gewone request: één keer /auth/refresh (single-flight),
 *   nieuwe tokens opslaan en de oorspronkelijke request precies één keer opnieuw.
 * - Nooit refreshen bij een 401 van /auth/login, /auth/two-factor of /auth/refresh.
 * - Wijst de server het refresh token af: tokens wissen en onSessionExpired
 *   aanroepen (AuthContext zet de status dan op uitgelogd -> /login).
 * - Alle fouten worden een ApiError.
 */
import type { TokenStorage } from '../auth/tokenStorage'
import type {
  AuthenticatedResponse,
  DashboardResponse,
  LoginResponse,
  LogoutResponse,
  MeResponse,
  RefreshResponse,
  TokenPair,
  TwoFactorResponse,
  WpErrorResponse,
} from './types'

export class ApiError extends Error {
  /** HTTP-status; 0 bij een netwerkfout. */
  readonly status: number
  /** Foutcode van de backend (bijv. hw_api_rate_limited), of network_error / http_<status>. */
  readonly code: string
  /** Alleen bij 429: seconden tot een nieuwe poging mag (uit Retry-After of data.retry_after). */
  readonly retryAfter?: number
  /** Alleen bij fouten van /auth/two-factor: true = de gebruiker moet opnieuw inloggen. */
  readonly restartLogin?: boolean

  constructor(
    status: number,
    code: string,
    message: string,
    extra: { retryAfter?: number; restartLogin?: boolean } = {},
  ) {
    super(message)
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

/** Endpoints waarbij een 401 nooit tot een refresh leidt. */
const NO_REFRESH_PATHS = new Set(['/auth/login', '/auth/two-factor', '/auth/refresh'])

/** Endpoints die zonder Bearer-token worden aangeroepen. */
const PUBLIC_PATHS = NO_REFRESH_PATHS

export interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  query?: Record<string, string | number | undefined>
  signal?: AbortSignal
}

export interface ApiClientOptions {
  /** Bijv. /wp-json/horecawaarheid/v1 (dev) of de volledige https-URL (native). */
  baseUrl: string
  storage: TokenStorage
  fetch?: typeof fetch
  /** Naam van dit apparaat, zichtbaar bij de sessies in WordPress. */
  deviceName?: string
  /** Wordt aangeroepen als de sessie niet meer te herstellen is. */
  onSessionExpired?: () => void
}

export type ApiClient = ReturnType<typeof createApiClient>

export function createApiClient(options: ApiClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const storage = options.storage
  const doFetch: typeof fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const deviceName = options.deviceName ?? 'Webbrowser'
  let onSessionExpired = options.onSessionExpired

  /** De refresh die nu loopt; alle 401's wachten op dezelfde promise. */
  let refreshPromise: Promise<void> | null = null

  function buildUrl(path: string, query?: RequestOptions['query']): string {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) params.set(key, String(value))
    }
    const qs = params.toString()
    return `${baseUrl}${path}${qs ? `?${qs}` : ''}`
  }

  async function send(path: string, opts: RequestOptions, accessToken: string | null): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`

    try {
      return await doFetch(buildUrl(path, opts.query), {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      throw new ApiError(0, 'network_error', 'Geen verbinding met de server. Controleer je internetverbinding.')
    }
  }

  async function parse<T>(response: Response): Promise<T> {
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

  async function saveTokens(pair: TokenPair): Promise<void> {
    await storage.set({ accessToken: pair.access_token, refreshToken: pair.refresh_token })
  }

  async function expireSession(): Promise<void> {
    await storage.clear()
    onSessionExpired?.()
  }

  async function doRefresh(): Promise<void> {
    const { refreshToken } = await storage.get()
    if (!refreshToken) {
      await expireSession()
      throw new ApiError(401, 'hw_api_unauthorized', 'Log in om verder te gaan.')
    }

    try {
      const response = await send('/auth/refresh', { method: 'POST', body: { refresh_token: refreshToken } }, null)
      const pair = await parse<RefreshResponse>(response)
      await saveTokens(pair)
    } catch (error) {
      // Server wijst het refresh token af (verlopen, ingetrokken, hergebruikt):
      // de sessie is weg. Bij een netwerkfout, 429 of 5xx blijven de tokens staan,
      // zodat een tijdelijke storing de gebruiker niet uitlogt.
      if (isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 429) {
        await expireSession()
      }
      throw error
    }
  }

  /** Single-flight: hoogstens één /auth/refresh tegelijk. */
  function refreshSession(): Promise<void> {
    if (!refreshPromise) {
      refreshPromise = doRefresh().finally(() => {
        refreshPromise = null
      })
    }
    return refreshPromise
  }

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    if (PUBLIC_PATHS.has(path)) {
      // Nooit een Bearer-token meesturen: de plugin keurt dan de hele request af
      // als dat token ongeldig is. En nooit refreshen bij een 401.
      return parse<T>(await send(path, opts, null))
    }

    // Loopt er al een refresh, wacht daar dan eerst op.
    if (refreshPromise) await refreshPromise.catch(() => undefined)

    const stored = await storage.get()
    let accessToken = stored.accessToken

    // Geen access token in het geheugen (bijv. na herladen), wel een refresh token:
    // eerst vernieuwen in plaats van een request te doen die zeker 401 geeft.
    if (!accessToken && stored.refreshToken) {
      await refreshSession()
      accessToken = (await storage.get()).accessToken
    }

    const response = await send(path, opts, accessToken)
    if (response.status !== 401) return parse<T>(response)

    // 401: alleen een nieuwe refresh als niemand anders het token intussen al heeft
    // vernieuwd. Anders direct opnieuw proberen met het nieuwe token.
    const current = await storage.get()
    if (!current.refreshToken) {
      await expireSession()
      return parse<T>(response)
    }
    if (current.accessToken === accessToken) {
      await refreshSession()
    }

    const { accessToken: newToken } = await storage.get()
    // Precies één nieuwe poging; een tweede 401 wordt gewoon een ApiError.
    return parse<T>(await send(path, opts, newToken))
  }

  return {
    request,

    setSessionExpiredHandler(handler: (() => void) | undefined) {
      onSessionExpired = handler
    },

    async hasStoredSession(): Promise<boolean> {
      const { refreshToken } = await storage.get()
      return Boolean(refreshToken)
    },

    /** Stil een nieuw tokenpaar ophalen met het opgeslagen refresh token. */
    refresh(): Promise<void> {
      return refreshSession()
    },

    async login(email: string, password: string): Promise<LoginResponse> {
      const result = await request<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { email, password, device_name: deviceName },
      })
      if (result.status === 'authenticated') await saveTokens(result)
      return result
    },

    async verifyTwoFactor(challengeToken: string, code: string): Promise<AuthenticatedResponse> {
      const result = await request<TwoFactorResponse>('/auth/two-factor', {
        method: 'POST',
        body: { challenge_token: challengeToken, code, device_name: deviceName },
      })
      await saveTokens(result)
      return result
    },

    /** Beëindigt de sessie op de server; de tokens worden altijd gewist. */
    async logout(): Promise<void> {
      try {
        const { accessToken, refreshToken } = await storage.get()
        if (accessToken || refreshToken) {
          await request<LogoutResponse>('/auth/logout', { method: 'POST' })
        }
      } catch {
        // Ook als de server niet reageert: lokaal uitloggen gaat altijd door.
      } finally {
        await storage.clear()
      }
    },

    me(signal?: AbortSignal): Promise<MeResponse> {
      return request<MeResponse>('/me', { signal })
    },

    dashboard(entryId?: number, signal?: AbortSignal): Promise<DashboardResponse> {
      return request<DashboardResponse>('/dashboard', { query: { entry_id: entryId || undefined }, signal })
    },
  }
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
