/**
 * API-client voor alle endpoints behalve /auth/* (die lopen via auth/session.ts).
 *
 * - Stuurt "Authorization: Bearer <access token>" mee.
 * - Verloopt het access token binnen 60 seconden: eerst verversen (proactief).
 * - Bij een 401: één keer refreshAccessToken() en het request één keer opnieuw.
 *   Faalt dat ook, dan logout() en terug naar het loginscherm. Geen lussen.
 */
import { accessTokenExpiresWithin, getAccessToken } from '../auth/accessToken'
import { getSecureStorage } from '../auth/secureStorage'
import { logout, refreshAccessToken } from '../auth/session'
import { isSessionRejected, parse, send, type RequestOptions } from './http'
import type { DashboardResponse, MeResponse } from './types'

/** Ververs het access token als het binnen deze tijd verloopt. */
export const PROACTIVE_REFRESH_MS = 60_000

/** Een geldig access token, zo nodig eerst ververst. */
async function ensureAccessToken(): Promise<string | null> {
  if (!accessTokenExpiresWithin(PROACTIVE_REFRESH_MS)) return getAccessToken()

  try {
    await refreshAccessToken()
  } catch (error) {
    if (isSessionRejected(error)) {
      await logout()
      throw error
    }
    // Tijdelijke fout (netwerk, 429, 5xx): het huidige token gebruiken zolang het nog geldig is.
    const current = getAccessToken()
    if (current) return current
    throw error
  }
  return getAccessToken()
}

/**
 * Bij het hervatten van de app: is het access token (bijna) verlopen en is er
 * een sessie, dan nu verversen. Gooit nooit: bij een netwerkfout probeert het
 * volgende request het opnieuw; een afgewezen sessie is al uitgelogd.
 */
export async function refreshSessionIfNeeded(): Promise<void> {
  if (!accessTokenExpiresWithin(PROACTIVE_REFRESH_MS)) return
  try {
    if (!(await getSecureStorage().getRefreshToken())) return
    await ensureAccessToken()
  } catch {
    // zie hierboven
  }
}

/** Een request naar de API met het access token. Gebruik dit niet voor /auth/*. */
export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return parse<T>(await authorizedSend(path, opts)) // gooit een ApiError bij een niet-2xx-status
}

/**
 * Een binair antwoord (bijv. een PDF), met dezelfde token- en 401-afhandeling.
 * Een fout komt als JSON en wordt een ApiError.
 */
export async function apiRequestBinary(path: string, opts: RequestOptions = {}): Promise<ArrayBuffer> {
  return (await apiRequestFile(path, opts)).data
}

/** Een binair antwoord met de bestandsnaam uit Content-Disposition. */
export interface ApiFile {
  data: ArrayBuffer
  /** Uit Content-Disposition, alleen de naam (zonder map); null als die ontbreekt. */
  filename: string | null
  /** Content-Type zonder parameters (bijv. application/pdf), of een lege string. */
  contentType: string
}

/**
 * Als apiRequestBinary, plus de bestandsnaam en het type. Content-Disposition
 * is leesbaar omdat de plugin die header in Access-Control-Expose-Headers zet.
 */
export async function apiRequestFile(path: string, opts: RequestOptions = {}): Promise<ApiFile> {
  const response = await authorizedSend(path, opts)
  if (!response.ok) return parse<never>(response)
  return {
    data: await response.arrayBuffer(),
    filename: parseContentDispositionFilename(response.headers.get('Content-Disposition')),
    contentType: (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase(),
  }
}

/**
 * De bestandsnaam uit een Content-Disposition-header: filename* (RFC 5987)
 * gaat voor filename. Mappen en stuurtekens worden weggehaald.
 */
export function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null

  let name: string | null = null
  const extended = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header)
  if (extended) {
    try {
      name = decodeURIComponent(extended[2].trim().replace(/^"|"$/g, ''))
    } catch {
      name = null
    }
  }
  if (name === null) {
    const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(header)
    if (plain) name = (plain[1] ?? plain[2]).replace(/\\(.)/g, '$1').trim()
  }
  if (!name) return null

  // eslint-disable-next-line no-control-regex
  const safe = (name.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return safe && safe !== '.' && safe !== '..' ? safe : null
}

/** Verstuurt met het access token; bij een 401 één refresh en precies één nieuwe poging. */
async function authorizedSend(path: string, opts: RequestOptions): Promise<Response> {
  if (path.startsWith('/auth/')) {
    throw new Error('apiRequest: gebruik auth/session.ts voor /auth/-endpoints')
  }

  const sentToken = await ensureAccessToken()
  const first = await send(path, opts, sentToken)
  if (first.status !== 401) return first

  // 401: één refresh. Heeft een ander request het token intussen al ververst,
  // dan meteen opnieuw proberen met dat nieuwe token (geen tweede refresh).
  const current = getAccessToken()
  if (!current || current === sentToken) {
    try {
      await refreshAccessToken()
    } catch (error) {
      if (isSessionRejected(error)) await logout()
      throw error
    }
  }

  // Precies één nieuwe poging.
  const retry = await send(path, opts, getAccessToken())
  if (retry.status === 401) await logout()
  return retry
}

export const api = {
  me(signal?: AbortSignal): Promise<MeResponse> {
    return apiRequest<MeResponse>('/me', { signal })
  },

  dashboard(entryId?: number, signal?: AbortSignal): Promise<DashboardResponse> {
    return apiRequest<DashboardResponse>('/dashboard', { query: { entry_id: entryId || undefined }, signal })
  },
}
