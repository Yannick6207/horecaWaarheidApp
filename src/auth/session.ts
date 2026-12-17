/**
 * Sessielogica: inloggen, 2FA, herstellen bij het opstarten, verversen en uitloggen.
 *
 * - Access token: alleen in het geheugen (accessToken.ts).
 * - Refresh token: alleen via getSecureStorage() (secureStorage.ts).
 * - Het refresh token ROTEERT: elke /auth/refresh geeft een nieuw token en het
 *   oude is daarna ongeldig. Daarom loopt er hoogstens één refresh tegelijk
 *   (single-flight) en wordt het nieuwe token direct opgeslagen.
 *
 * Tokens komen nooit in React-state of context. De UI hoort alleen via
 * onSessionEnded() dat de sessie voorbij is (en gaat dan naar /login).
 */
import { ApiError, DEVICE_NAME, isSessionRejected, parse, send } from '../api/http'
import type {
  AuthenticatedResponse,
  LoginResponse,
  RefreshResponse,
  TokenPair,
  TwoFactorResponse,
} from '../api/types'
import { clearAccessToken, getAccessToken, setAccessToken } from './accessToken'
import { getSecureStorage } from './secureStorage'

// ---------------------------------------------------------------------------
// Melding "sessie voorbij"
// ---------------------------------------------------------------------------

type Listener = () => void
const listeners = new Set<Listener>()

/** Wordt aangeroepen als de sessie eindigt (uitgelogd of door de server afgewezen). */
export function onSessionEnded(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// ---------------------------------------------------------------------------
// Interne toestand
// ---------------------------------------------------------------------------

/** De refresh die nu loopt; iedereen die wil verversen wacht op deze promise. */
let refreshPromise: Promise<void> | null = null

/**
 * Wordt opgehoogd bij elke nieuwe of beëindigde sessie. Komt een refresh-antwoord
 * binnen nadat de sessie intussen is beëindigd (bijv. uitgelogd tijdens de
 * refresh), dan wordt het niet meer opgeslagen.
 */
let generation = 0

function unauthorized(): ApiError {
  return new ApiError(401, 'hw_api_unauthorized', 'Log in om verder te gaan.')
}

function assertTokenPair(pair: TokenPair | null | undefined): asserts pair is TokenPair {
  if (
    !pair ||
    typeof pair.access_token !== 'string' ||
    typeof pair.refresh_token !== 'string' ||
    !pair.refresh_token.startsWith('hwr_')
  ) {
    throw new ApiError(0, 'invalid_response', 'Onverwacht antwoord van de server.')
  }
}

/** Nieuw tokenpaar: eerst het refresh token veilig opslaan, dan het access token in het geheugen. */
async function storeTokenPair(pair: TokenPair): Promise<void> {
  assertTokenPair(pair)
  await getSecureStorage().setRefreshToken(pair.refresh_token)
  setAccessToken(pair.access_token, pair.expires_in)
}

async function startSession(pair: TokenPair): Promise<void> {
  generation++ // een eventuele refresh van een vorige sessie telt niet meer
  await storeTokenPair(pair)
}

/** Wist alle tokens lokaal en meldt het aan de UI. Gooit nooit. */
async function endSession(): Promise<void> {
  generation++
  clearAccessToken()
  try {
    await getSecureStorage().clearRefreshToken()
  } catch {
    // Bijv. een native adapter die nog niet gebouwd is. Het access token is al weg.
  }
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      // Eén kapotte listener mag het uitloggen niet tegenhouden.
    }
  }
}

// ---------------------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------------------

async function doRefresh(): Promise<void> {
  const startGeneration = generation
  const refreshToken = await getSecureStorage().getRefreshToken()

  if (!refreshToken || !refreshToken.startsWith('hwr_')) {
    // Geen of een kapot token: opruimen en terug naar login.
    await endSession()
    throw unauthorized()
  }

  let pair: RefreshResponse
  try {
    const response = await send('/auth/refresh', { method: 'POST', body: { refresh_token: refreshToken } }, null)
    pair = await parse<RefreshResponse>(response)
  } catch (error) {
    // Verlopen, ingetrokken of hergebruikt token (401 e.d.): de sessie is weg.
    // Netwerkfout, 429 of 5xx: tokens laten staan, het kan zo weer werken.
    if (isSessionRejected(error) && generation === startGeneration) await endSession()
    throw error
  }

  // Intussen uitgelogd of opnieuw ingelogd: dit antwoord hoort bij een oude sessie.
  if (generation !== startGeneration) throw unauthorized()

  // Het oude refresh token is nu ongeldig: het nieuwe direct opslaan.
  await storeTokenPair(pair)
}

/**
 * Single-flight: hoogstens één /auth/refresh tegelijk. Wie tijdens een lopende
 * refresh aanroept, krijgt dezelfde promise en er gaat geen tweede request uit.
 */
export function refreshAccessToken(): Promise<void> {
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

/**
 * Bij het opstarten: staat er een refresh token, dan een nieuw tokenpaar ophalen.
 *
 * @returns true = ingelogd, false = naar het loginscherm.
 * @throws ApiError bij een netwerkfout, 429 of 5xx. Het refresh token blijft dan
 *         staan, zodat een volgende start het opnieuw kan proberen.
 */
export async function restoreSession(): Promise<boolean> {
  const refreshToken = await getSecureStorage().getRefreshToken()
  if (!refreshToken) return false

  try {
    await refreshAccessToken()
    return true
  } catch (error) {
    // 401 of een ongeldig token: doRefresh heeft alles al gewist en de UI gemeld.
    if (isSessionRejected(error)) return false
    throw error
  }
}

// ---------------------------------------------------------------------------
// Login, 2FA, logout
// ---------------------------------------------------------------------------

/** POST /auth/login. Bij status "authenticated" worden de tokens opgeslagen. */
export async function login(email: string, password: string): Promise<LoginResponse> {
  const response = await send(
    '/auth/login',
    { method: 'POST', body: { email, password, device_name: DEVICE_NAME } },
    null,
  )
  const result = await parse<LoginResponse>(response)
  if (result.status === 'authenticated') await startSession(result)
  return result
}

/** POST /auth/two-factor. Bij succes worden de tokens opgeslagen. */
export async function verifyTwoFactor(challengeToken: string, code: string): Promise<AuthenticatedResponse> {
  const response = await send(
    '/auth/two-factor',
    { method: 'POST', body: { challenge_token: challengeToken, code, device_name: DEVICE_NAME } },
    null,
  )
  const result = await parse<TwoFactorResponse>(response)
  await startSession(result)
  return result
}

/**
 * Beëindigt de sessie op de server (fouten worden genegeerd) en wist daarna
 * ALTIJD het access token en het refresh token.
 */
export async function logout(): Promise<void> {
  try {
    let accessToken = getAccessToken()

    // /auth/logout vereist een geldig Bearer access token. Is dat verlopen, dan
    // eerst verversen, anders blijft de sessie op de server 30 dagen bestaan.
    if (!accessToken && (await getSecureStorage().getRefreshToken())) {
      await refreshAccessToken()
      accessToken = getAccessToken()
    }

    if (accessToken) await send('/auth/logout', { method: 'POST' }, accessToken)
  } catch {
    // Server onbereikbaar, token al ongeldig, enz.: lokaal uitloggen gaat altijd door.
  } finally {
    await endSession()
  }
}
