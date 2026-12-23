/**
 * Request- en responsevormen van de Horecawaarheid REST API
 * (namespace horecawaarheid/v1).
 *
 * Overgenomen uit de plugin, niet verzonnen:
 * - includes/api/api-routes-auth.php       (login, two-factor, refresh, logout, me)
 * - includes/api/api-routes-dashboard.php  (dashboard)
 * - includes/api/api-tokens.php            (tokenpaar, user-payload, tokenfouten)
 * - includes/api/api-auth.php              (Bearer-authenticatie, 401/403)
 * - includes/api/api-routes-account.php    (registreren, account verwijderen)
 */

// ---------------------------------------------------------------------------
// Fouten
// ---------------------------------------------------------------------------

/** Standaard WP_Error-response van de WordPress REST API. */
export interface WpErrorResponse {
  code: string
  message: string
  data?: {
    status?: number
    /** Alleen bij 429 hw_api_rate_limited van /auth/login (ook als Retry-After-header). */
    retry_after?: number
    /** Alleen bij fouten van /auth/two-factor: true = terug naar het loginscherm. */
    restart_login?: boolean
    /** Alleen bij validatiefouten (bijv. /auth/register): melding per veld. */
    fields?: Record<string, string>
    /** Alleen bij 400 hw_account_delete_2fa_required: meesturen met de code. */
    challenge_token?: string
    /** Alleen bij 2FA-fouten van /account/delete: true = nieuwe code aanvragen. */
    restart_two_factor?: boolean
    /** Alleen bij 409 hw_account_delete_minimum_term_active: zelfde velden als de preview. */
    blocked_reason?: string
    blocked_until?: string
    minimum_term?: MinimumTerm | null
    [key: string]: unknown
  }
}

/** Foutcodes die de plugin in de app-API kan teruggeven. */
export type ApiErrorCode =
  // /auth/login
  | 'hw_api_invalid_login' // 401, generieke melding (verraadt niet of het account bestaat)
  | 'hw_api_rate_limited' // 429 (login: met Retry-After; two-factor/refresh: zonder)
  | 'hw_2fa_rate_limited' // 429, te veel verificatiecodes aangevraagd
  | 'hw_2fa_mail_failed' // 503, verificatiemail kon niet verstuurd worden
  // /auth/two-factor (401, met data.restart_login)
  | 'hw_2fa_missing' // restart_login: false
  | 'hw_2fa_invalid' // restart_login: false
  | 'hw_2fa_expired' // restart_login: true
  | 'hw_2fa_locked' // restart_login: true
  | 'hw_2fa_user_missing' // restart_login: true
  // tokens (alle endpoints met Bearer, en /auth/refresh)
  | 'hw_api_invalid_token' // 401
  | 'hw_api_token_expired' // 401
  | 'hw_api_token_reused' // 401, refresh token was al gebruikt: sessie ingetrokken
  | 'hw_api_unauthorized' // 401, geen (geldige) gebruiker
  | 'hw_api_https_required' // 403, Bearer zonder HTTPS
  | 'hw_api_account_blocked' // 403
  | 'hw_token_forbidden_namespace' // 403
  | 'hw_api_token_store_failed' // 500
  // /dashboard
  | 'hw_api_entry_not_found' // 404
  // /account/delete (zie docs/API-ACCOUNT.md)
  | 'hw_account_delete_2fa_required' // 400, code gemaild, met data.challenge_token
  | 'hw_account_delete_admin_forbidden' // 400
  | 'hw_account_delete_confirm_mismatch' // 400
  | 'hw_account_delete_invalid_password' // 403
  | 'hw_account_delete_minimum_term_active' // 409, met blocked_reason, blocked_until, minimum_term
  | 'hw_account_delete_billing_failed' // 503
  | 'hw_account_delete_failed' // 500
  // overig (bijv. WordPress-validatie: rest_missing_callback_param)
  | (string & {})

// ---------------------------------------------------------------------------
// Gebruiker en abonnement
// ---------------------------------------------------------------------------

/** hw_api_user_role(): admin = beheerder, staff = medewerker (hw_medewerker). */
export type UserRole = 'admin' | 'staff' | 'customer'

/** hw_api_user_permissions(): welke extra schermen de app toont. De server controleert zelf ook. */
export interface UserPermissions {
  /** Supportpaneel (/support/*) in plaats van de assistent, zoals op de website. */
  support: boolean
  /** Tab Klanten in het supportpaneel. */
  support_customers: boolean
  /** Backoffice-notities, alleen beheerders. */
  notes: boolean
}

/** hw_api_user_payload() */
export interface ApiUser {
  id: number
  email: string
  display_name: string
  two_factor_enabled: boolean
  /** Ontbreekt bij een oudere server: dan geldt customer. */
  role?: UserRole
  permissions?: UserPermissions
}

export interface UsageCounter {
  used: number
  limit: number
}

/** hw_api_subscription_payload(); null als de abonnementsmodule ontbreekt. */
export interface Subscription {
  plan: string
  name: string
  status: string
  usage: {
    contract_analyses: UsageCounter
    stored_analyses: UsageCounter
    ai_chat: UsageCounter
  }
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/** POST /auth/login */
export interface LoginRequest {
  email: string
  password: string
  device_name?: string
}

/** POST /auth/two-factor */
export interface TwoFactorRequest {
  challenge_token: string
  /** 6-cijferige code uit de e-mail. */
  code: string
  device_name?: string
}

/** POST /auth/refresh */
export interface RefreshRequest {
  refresh_token: string
}

/** hw_api_issue_token_pair() */
export interface TokenPair {
  token_type: 'Bearer'
  /** hwa_..., geldig expires_in seconden (900). */
  access_token: string
  expires_in: number
  /** hwr_..., geldig refresh_expires_in seconden (30 dagen); roteert bij elke refresh. */
  refresh_token: string
  refresh_expires_in: number
  session_id: string
}

/** Geslaagde login of 2FA-verificatie (hw_api_complete_login). */
export interface AuthenticatedResponse extends TokenPair {
  status: 'authenticated'
  user: ApiUser
}

/** Login gelukt, maar 2FA via e-mail is nodig. */
export interface TwoFactorRequiredResponse {
  status: 'two_factor_required'
  challenge_token: string
  /** Seconden (600). */
  expires_in: number
  delivery: 'email'
}

export type LoginResponse = AuthenticatedResponse | TwoFactorRequiredResponse

export type TwoFactorResponse = AuthenticatedResponse

/** POST /auth/refresh: let op, zonder user. */
export interface RefreshResponse extends TokenPair {
  status: 'authenticated'
}

/** POST /auth/logout */
export interface LogoutResponse {
  status: 'logged_out'
}

/** GET /me */
export interface MeResponse extends ApiUser {
  subscription: Subscription | null
}

// ---------------------------------------------------------------------------
// Account verwijderen
// ---------------------------------------------------------------------------

/** Lopende minimumtermijn (hw_subscription_row_minimum_term). Datums als YYYY-MM-DD. */
export interface MinimumTerm {
  ends_at: string
  remaining_payments: number
  amount_cents: number
  currency: string
  next_payment_at: string | null
  /** true als de klant al heeft opgezegd: het abonnement stopt op ends_at. */
  cancellation_requested: boolean
}

export type DeleteBlockedReason = 'admin' | 'minimum_term_active' | (string & {})

/** GET /account/delete-preview */
export interface DeletePreviewResponse {
  can_delete: boolean
  blocked_reason: DeleteBlockedReason | null
  /** Bij minimum_term_active: einddatum (YYYY-MM-DD). */
  blocked_until: string | null
  two_factor_required: boolean
  minimum_term: MinimumTerm | null
}

/** POST /account/delete (200) */
export interface DeleteAccountResponse {
  status: 'deleted'
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

/** Kleurtoon die de backend aan KPI's, waarschuwingen en trends geeft. */
export type Tone = 'green' | 'orange' | 'red' | 'neutral' | (string & {})

export interface DashboardKpi {
  key: string
  label: string
  value: number | null
  unit: 'percent'
  status: string
  tone: Tone
}

/** hw_dashboard_warning_rows() */
export interface DashboardWarning {
  tone: Tone
  icon: string
  title: string
  message: string
}

export interface DashboardTrend {
  value: number | null
  label: string
  tone: Tone
}

/** hw_get_financial_advices() */
export interface DashboardAdvice {
  title: string
  explanation: string
  priority: string
  basis: string
  action: string
}

export interface DashboardEntry {
  id: number
  week_key: string
  mode: string
  /** ISO 8601 (UTC). */
  created_at: string
}

/** GET /dashboard[?entry_id=123]. Ruwe getallen; opmaak doet de app. */
export interface DashboardResponse {
  has_data: boolean
  currency: 'EUR'
  period: {
    week_key: string
    compare_label: string
  }
  selected_entry_id: number
  figures: {
    omzet: number
    inkoopkosten: number
    personeelskosten: number
    huurkosten: number
    overige_kosten: number
    totale_kosten: number
    brutowinst: number
    nettowinst: number
  }
  /** null als de omzet 0 is. */
  percentages: {
    winstmarge: number | null
    inkoopkosten: number | null
    personeelskosten: number | null
    huurkosten: number | null
  }
  kpis: DashboardKpi[]
  warnings: DashboardWarning[]
  trends: DashboardTrend[]
  advices: DashboardAdvice[]
  contract_count: number
  entries: DashboardEntry[]
  subscription: Subscription | null
}
