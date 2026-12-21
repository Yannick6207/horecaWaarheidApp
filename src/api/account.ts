/**
 * Account aanmaken en verwijderen. Endpoints: zie docs/API-ACCOUNT.md.
 */
import { apiRequest } from './client'
import { parse, parseMinimumTerm, send } from './http'
import type { DeleteAccountResponse, DeletePreviewResponse } from './types'
import { deviceName } from '../platform'

export interface RegisterInput {
  kvk_nummer: string
  contactpersoon: string
  email: string
  telefoon: string
  plaats: string
  password: string
  accepted_terms: boolean
}

export interface RegisterResponse {
  status: 'verification_pending'
  message: string
}

/** POST /auth/register. Geeft geen tokens: eerst de e-mail verifiëren, dan inloggen. */
export async function register(input: RegisterInput): Promise<RegisterResponse> {
  // Velden expliciet uitkiezen: nooit meer meesturen dan de API verwacht.
  const payload = {
    kvk_nummer: input.kvk_nummer,
    contactpersoon: input.contactpersoon,
    email: input.email,
    telefoon: input.telefoon,
    plaats: input.plaats,
    password: input.password,
    accepted_terms: input.accepted_terms,
    device_name: deviceName(),
  }
  const response = await send('/auth/register', { method: 'POST', body: payload }, null)
  return parse<RegisterResponse>(response)
}

/**
 * GET /account/delete-preview: mag het account nu verwijderd worden, en is er
 * een 2FA-code nodig? Ontbrekende velden (oudere server) krijgen een veilige standaard.
 */
export async function getDeletePreview(signal?: AbortSignal): Promise<DeletePreviewResponse> {
  const data = await apiRequest<Partial<DeletePreviewResponse> | null>('/account/delete-preview', { signal })
  return {
    can_delete: data?.can_delete !== false,
    blocked_reason: typeof data?.blocked_reason === 'string' ? data.blocked_reason : null,
    blocked_until: typeof data?.blocked_until === 'string' ? data.blocked_until : null,
    two_factor_required: data?.two_factor_required === true,
    minimum_term: parseMinimumTerm(data?.minimum_term),
  }
}

export interface DeleteAccountInput {
  password: string
  confirmEmail: string
  /** Tweede stap bij 2FA: uit ApiError.challengeToken van de eerste aanroep. */
  challengeToken?: string
  /** Tweede stap bij 2FA: de 6-cijferige code uit de mail. */
  code?: string
}

/**
 * POST /account/delete met wachtwoord en e-mailadres ter bevestiging.
 *
 * Met 2FA geeft de eerste aanroep (zonder challengeToken en code) een ApiError
 * hw_account_delete_2fa_required met challengeToken; stuur daarna alles opnieuw,
 * met challengeToken en code. Bij succes heeft de server alle sessies
 * ingetrokken; de aanroeper wist de lokale tokens.
 */
export async function deleteAccount(input: DeleteAccountInput): Promise<void> {
  const body: Record<string, string> = { password: input.password, confirm_email: input.confirmEmail }
  if (input.challengeToken && input.code) {
    body.challenge_token = input.challengeToken
    body.code = input.code
  }
  await apiRequest<DeleteAccountResponse>('/account/delete', { method: 'POST', body })
}

/** Dezelfde wachtwoordeisen als de website (hw_password_criteria). */
export const PASSWORD_RULES: Array<{ key: string; label: string; test: (password: string) => boolean }> = [
  { key: 'length', label: 'Minimaal 12 tekens', test: (p) => p.length >= 12 },
  { key: 'uppercase', label: 'Minimaal 1 hoofdletter', test: (p) => /[A-Z]/.test(p) },
  { key: 'lowercase', label: 'Minimaal 1 kleine letter', test: (p) => /[a-z]/.test(p) },
  { key: 'number', label: 'Minimaal 1 cijfer', test: (p) => /[0-9]/.test(p) },
  { key: 'special', label: 'Minimaal 1 speciaal teken, zoals ! @ # $ %', test: (p) => /[^A-Za-z0-9]/.test(p) },
]

/** Zoals hw_normalize_kvk_number: spaties, punten en streepjes weg. */
export function normalizeKvk(value: string): string {
  return value.replace(/[\s.-]+/g, '')
}

export type RegisterFormValues = Omit<RegisterInput, 'accepted_terms'> & { password_confirm: string }
export type RegisterFieldErrors = Partial<Record<keyof RegisterFormValues | 'accepted_terms', string>>

/** Dezelfde controles als de website; de server controleert ze opnieuw. */
export function validateRegistration(values: RegisterFormValues, acceptedTerms: boolean): RegisterFieldErrors {
  const errors: RegisterFieldErrors = {}
  if (!/^\d{8}$/.test(normalizeKvk(values.kvk_nummer))) errors.kvk_nummer = 'Vul een geldig KVK-nummer van 8 cijfers in.'
  if (!values.contactpersoon.trim()) errors.contactpersoon = 'Vul een contactpersoon in.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = 'Vul een geldig e-mailadres in.'
  if (!PASSWORD_RULES.every((rule) => rule.test(values.password))) {
    errors.password = 'Je wachtwoord voldoet nog niet aan alle eisen.'
  }
  if (values.password !== values.password_confirm) errors.password_confirm = 'De wachtwoorden komen niet overeen.'
  if (!acceptedTerms) errors.accepted_terms = 'Ga akkoord met de Algemene Voorwaarden en Privacyverklaring.'
  return errors
}
