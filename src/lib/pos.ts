/** Hulpfuncties voor de schermen Kassakoppeling (PosPage, PosConnectionPage). */
import { isApiError } from '../api/http'
import type { PosConnection, PosField } from '../api/pos'
import { formatWait } from './format'

/** Kleur van de koppelingstatus. */
export function connectionTone(status: string): string {
  if (status === 'active') return 'tone-green'
  if (status === 'error') return 'tone-red'
  return 'tone-neutral'
}

/** Kleur van de syncstatus van een dag: verwerkt groen, overgeslagen oranje, mislukt rood. */
export function syncTone(status: string | null): string {
  if (status === 'synced') return 'tone-green'
  if (!status || status === 'no_revenue') return 'tone-neutral'
  if (status === 'failed') return 'tone-red'
  return 'tone-orange'
}

/** Korte tekst voor de badge; de uitleg (sync_status_label) staat ernaast. */
export function syncShortLabel(status: string | null): string {
  if (status === 'synced') return 'Verwerkt'
  if (status === 'no_revenue') return 'Geen omzet'
  if (!status || status === 'locked' || status === 'failed') return 'Nog niet verwerkt'
  return 'Niet verwerkt'
}

/** De naam die de gebruiker koos, anders de naam van de kassa. */
export function connectionName(connection: PosConnection): string {
  return connection.label || connection.provider_label
}

/**
 * Melding bij een mislukte actie. 429: wanneer het weer mag; 403: het pakket.
 * Null na een 401 (dan stuurt AuthContext naar /login).
 */
export function posErrorText(err: unknown, fallback: string): string | null {
  if (isApiError(err) && err.status === 401) return null
  if (isApiError(err) && err.status === 429) {
    return err.retryAfter ? `Dit kan eens per minuut per koppeling. Probeer het opnieuw over ${formatWait(err.retryAfter)}.` : err.message
  }
  return isApiError(err) ? err.message : fallback
}

/** Veldfouten van de server voor de inloggegevens heten credentials.<veld>. */
export const credentialError = (errors: Record<string, string>, key: string) => errors[`credentials.${key}`]

/** Beginwaarden: bij een verplichte keuzelijst de eerste optie. */
export function initialCredentials(fields: PosField[]): Record<string, string> {
  return Object.fromEntries(fields.map((field) => [field.key, field.type === 'select' && field.required ? (field.options[0] ?? '') : '']))
}
