/**
 * Access token (hwa_..., 15 minuten geldig): ALLEEN in het geheugen.
 *
 * Nooit in localStorage, sessionStorage, cookies, IndexedDB, de URL of logs.
 * Na een herstart van de app is het weg; dat is de bedoeling. session.ts haalt
 * dan met het refresh token een nieuw access token op.
 *
 * Alleen src/auth/session.ts en src/api/client.ts gebruiken dit bestand.
 */

let token: string | null = null
/** Unix-tijd in ms waarop het token verloopt. */
let expiresAt = 0

/** Het access token, of null als er geen is of als het verlopen is. */
export function getAccessToken(): string | null {
  if (token !== null && Date.now() >= expiresAt) clearAccessToken()
  return token
}

/** @param expiresIn geldigheid in seconden, zoals de API hem teruggeeft (expires_in). */
export function setAccessToken(newToken: string, expiresIn: number): void {
  // De foutmelding bevat bewust het token niet.
  if (typeof newToken !== 'string' || !newToken.startsWith('hwa_')) {
    throw new Error('setAccessToken: ongeldig access token ontvangen')
  }
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error('setAccessToken: ongeldige expires_in ontvangen')
  }
  token = newToken
  expiresAt = Date.now() + expiresIn * 1000
}

export function clearAccessToken(): void {
  token = null
  expiresAt = 0
}

/** True als er geen geldig token is, of als het binnen `ms` milliseconden verloopt. */
export function accessTokenExpiresWithin(ms: number): boolean {
  return getAccessToken() === null || expiresAt - Date.now() <= ms
}
