/**
 * Abonnement, betalingen, facturen en opzeggen. Endpoints (plugin:
 * includes/api/api-routes-subscription.php):
 * - GET  /subscription                        het blok Mijn abonnement plus het verbruik
 * - GET  /subscription/payments?page=&status=&plan=   betalingsgeschiedenis (10 per pagina)
 * - GET  /invoices?page=&status=              facturen (10 per pagina)
 * - GET  /invoices/{id}/pdf                   de factuur-PDF (alleen de eigenaar, anders 404)
 * - GET  /subscription/cancel-preview         gegevens en teksten van de opzegpagina
 * - POST /subscription/cancel                 reason, note
 * - GET  /subscription/plans                  de pakketkaarten (alleen lezen)
 * - GET  /subscription/addons                 extra capaciteit: tegoed, extra gebruikers, producten
 * - POST /subscription/addons/{id}/cancel     een extra gebruiker stoppen
 *
 * Opzeggen geeft:
 * - 400 hw_cancel_reason_required (data.fields.reason)
 * - 409 hw_subscription_not_cancellable (al opgezegd of geen betaald abonnement;
 *   sinds open vraag 15a/b doet de website hetzelfde)
 * - 429 hw_api_rate_limited (5 per uur, gedeeld met de website)
 * - 502 hw_cancel_provider_failed, 500 hw_cancel_save_failed
 *
 * GET /subscription doet hetzelfde als Mijn abonnement op de website
 * (hw_ensure_user_subscription_history): het herstel van betaalrecords en
 * facturen en het herstel van extra gebruikers bij Mollie draaien hooguit eens
 * per 10 minuten per gebruiker (open vraag 15c/16a). Kiezen, upgraden en add-ons kopen gaan via de
 * website (manage_url); de app toont prijzen en die knoppen alleen in de
 * browser en Tauri (src/native/purchaseLinks.ts).
 *
 * Een extra gebruiker stoppen geeft 404 hw_addon_not_found (niet van jou),
 * 409 hw_addon_already_cancelled (al gestopt, zonder Mollie-aanroep), 429
 * hw_api_rate_limited (10 per uur, gedeeld met de website) of 502
 * hw_addon_cancel_failed (Mollie). Open vraag 16c.
 */
import { apiRequest, apiRequestFile } from './client'

export interface UsageItem {
  key: string
  label: string
  description: string
  used: number
  limit: number
  extra: number
  remaining: number
  unlimited: boolean
  reached: boolean
  /** 80% of meer gebruikt. */
  warning: boolean
  percentage: number
  /** Bijv. "2 van 5 gebruikt". */
  usage_text: string
  /** Bijv. "Nog 3 beschikbaar". */
  remaining_text: string
}

export interface SubscriptionDetails {
  plan: string
  name: string
  plan_label: string
  status: string
  status_label: string
  source: string
  source_label: string
  amount_cents: number
  /**
   * "Prijs per maand": wat Mollie de volgende keer afschrijft (open vraag 15d,
   * besluit 23-12-2026): het bedrag van het abonnement, anders de laatste
   * betaalde termijn, anders de pakketprijs.
   */
  amount_label: string
  /** Waar amount_* vandaan komt; ontbreekt bij een oudere server. */
  amount_source?: 'payment' | 'subscription' | 'plan'
  period_label: string
  started_label: string
  minimum_ends_label: string
  next_payment_label: string
  auto_renew: boolean
  auto_renew_label: string
  is_cancelled: boolean
  /** ISO 8601, alleen als is_cancelled. */
  active_until: string | null
  active_until_label: string
  mandate_status: string
  mandate_status_label: string
  can_cancel: boolean
  usage: UsageItem[]
  /** De abonnementenpagina van de website (kiezen en wijzigen). */
  manage_url: string
}

/** paid, failed, cancelled, refunded of pending (hw_subscription_status_tone). */
export type StatusTone = 'paid' | 'failed' | 'cancelled' | 'refunded' | 'pending'

export interface FilterOption {
  key: string
  label: string
}

export interface Payment {
  id: number
  created_at: string | null
  date_label: string
  plan: string
  plan_name: string
  amount_cents: number
  currency: string
  amount_label: string
  discount_label: string
  status: string
  status_label: string
  status_tone: StatusTone
  /** Alleen een echte Mollie-referentie, anders null. */
  reference: string | null
}

export interface Invoice {
  id: number
  invoice_number: string
  created_at: string | null
  date_label: string
  period_label: string
  total_cents: number
  currency: string
  amount_label: string
  status: string
  status_label: string
  status_tone: StatusTone
}

export interface Paged<T, F> {
  items: T[]
  page: number
  per_page: number
  total: number
  total_pages: number
  filters: F
}

export type PaymentsPage = Paged<Payment, { statuses: FilterOption[]; plans: FilterOption[] }>

export type InvoicesPage = Paged<Invoice, { statuses: FilterOption[] }>

export interface PaymentFilters {
  status?: string
  plan?: string
}

export interface InvoiceFilters {
  status?: string
}

export interface CancelConfirmation {
  title: string
  text: string
  /** Tekst over de nog geplande afschrijvingen. */
  payments: string
}

export type CancelPreview =
  | {
      cancellable: true
      name: string
      amount_label: string
      started_label: string
      effective_at: string | null
      effective_at_label: string
      remaining_payments: number
      reasons: FilterOption[]
      confirmation: CancelConfirmation
    }
  | {
      cancellable: false
      /** true als het al is opgezegd (de melding noemt dan de einddatum), false zonder betaald abonnement. */
      already_cancelled: boolean
      /** Waarom opzeggen niet kan (al opgezegd of geen betaald abonnement). */
      message: string
      reasons: FilterOption[]
    }

export interface CancelInput {
  reason: string
  note: string
}

export interface CancelResult {
  status: 'cancelled'
  effective_at: string | null
  effective_at_label: string
  message: string
  subscription: SubscriptionDetails
}

export interface Plan {
  id: string
  name: string
  amount_cents: number
  currency: string
  /** Bijv. "€ 49,00 p/m" of "€ 0". */
  price_label: string
  target: string
  /** "Meest gekozen". */
  popular: boolean
  /** Alle functies van het pakket (open vraag 16e). */
  features: FilterOption[]
  /** Hoeveel functies de kaart toont voordat "+N meer" de rest uitklapt (7, zoals de website). */
  features_visible: number
  limits: { monthly_analyses: number; stored_analyses: number; monthly_ai_chat: number; users: number }
  /** Bijv. "Analyses: 100 p/m". */
  limit_labels: string[]
  current: boolean
}

/** Standaard voor features_visible als de server die niet meestuurt (oudere plugin). */
export const PLAN_FEATURES_VISIBLE = 7

export interface PlansOverview {
  current_plan: string
  plans: Plan[]
  manage_url: string
}

export interface AddonProduct {
  key: string
  label: string
  resource: string
  quantity: number
  amount_cents: number
  currency: string
  /** Met " p/m" bij een extra gebruiker. */
  amount_label: string
  recurring: boolean
}

export interface AddonCredit {
  id: number
  resource: string
  /** Analyses, Opslag of AI-chat. */
  label: string
  amount_total: number
  amount_remaining: number
  expires_at: string | null
  expires_label: string
  /** Bijv. "7 van 10 resterend - geldig t/m 01-03-2027". */
  text: string
}

export interface ExtraUser {
  id: number
  quantity: number
  active_until: string | null
  active_until_label: string
  /** "Actief t/m 15-01-2027". */
  text: string
  /** Alleen als de verlenging nog loopt. */
  can_cancel: boolean
}

export interface AddonsOverview {
  plan: string
  intro: string
  /** false bij Free: dan staat de reden in message en zijn er geen producten. */
  available: boolean
  message: string
  products: AddonProduct[]
  credits: AddonCredit[]
  extra_users: ExtraUser[]
  manage_url: string
}

export interface AddonCancelResult {
  status: 'cancelled'
  message: string
  addons: AddonsOverview
}

export interface InvoiceFile {
  data: ArrayBuffer
  filename: string
  contentType: string
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

function normalizeSubscription(data: SubscriptionDetails): SubscriptionDetails {
  return { ...data, usage: list(data.usage), manage_url: text(data.manage_url) }
}

function normalizePage<T, F>(data: Paged<T, F>, filters: F): Paged<T, F> {
  const page = Math.max(1, Number(data.page) || 1)
  return {
    ...data,
    items: list<T>(data.items),
    page,
    total: Number(data.total) || 0,
    total_pages: Math.max(page, Number(data.total_pages) || 1),
    filters,
  }
}

function normalizeAddons(data: AddonsOverview): AddonsOverview {
  return {
    ...data,
    available: data.available === true,
    intro: text(data.intro),
    message: text(data.message),
    products: list(data.products),
    credits: list(data.credits),
    extra_users: list(data.extra_users),
    manage_url: text(data.manage_url),
  }
}

/** Een filter alleen meesturen als er een keuze is; een lege waarde is "alle". */
const filter = (value: string | undefined) => (value ? value : undefined)

export const subscriptionApi = {
  /** GET /subscription */
  async get(signal?: AbortSignal): Promise<SubscriptionDetails> {
    return normalizeSubscription(await apiRequest<SubscriptionDetails>('/subscription', { signal }))
  },

  /** GET /subscription/payments */
  async payments(page: number, filters: PaymentFilters = {}, signal?: AbortSignal): Promise<PaymentsPage> {
    const data = await apiRequest<PaymentsPage>('/subscription/payments', {
      query: { page, status: filter(filters.status), plan: filter(filters.plan) },
      signal,
    })
    return normalizePage(data, { statuses: list<FilterOption>(data.filters?.statuses), plans: list<FilterOption>(data.filters?.plans) })
  },

  /** GET /invoices */
  async invoices(page: number, filters: InvoiceFilters = {}, signal?: AbortSignal): Promise<InvoicesPage> {
    const data = await apiRequest<InvoicesPage>('/invoices', { query: { page, status: filter(filters.status) }, signal })
    return normalizePage(data, { statuses: list<FilterOption>(data.filters?.statuses) })
  },

  /** GET /invoices/{id}/pdf, met de naam uit Content-Disposition (of het factuurnummer). */
  async invoicePdf(invoice: Pick<Invoice, 'id' | 'invoice_number'>, signal?: AbortSignal): Promise<InvoiceFile> {
    const file = await apiRequestFile(`/invoices/${encodeURIComponent(String(invoice.id))}/pdf`, { signal })
    return {
      data: file.data,
      filename: file.filename ?? `${invoice.invoice_number || 'factuur'}.pdf`,
      contentType: file.contentType || 'application/pdf',
    }
  },

  /** GET /subscription/cancel-preview */
  async cancelPreview(signal?: AbortSignal): Promise<CancelPreview> {
    const data = await apiRequest<CancelPreview>('/subscription/cancel-preview', { signal })
    const reasons = list<FilterOption>(data.reasons)
    if (data.cancellable !== true) {
      const other = data as { message?: unknown; already_cancelled?: unknown }
      return { cancellable: false, already_cancelled: other.already_cancelled === true, message: text(other.message), reasons }
    }
    return {
      ...data,
      reasons,
      confirmation: {
        title: text(data.confirmation?.title),
        text: text(data.confirmation?.text),
        payments: text(data.confirmation?.payments),
      },
    }
  },

  /** GET /subscription/plans */
  async plans(signal?: AbortSignal): Promise<PlansOverview> {
    const data = await apiRequest<PlansOverview>('/subscription/plans', { signal })
    const plans = list<Plan>(data.plans).map((plan) => ({
      ...plan,
      features: list<FilterOption>(plan.features),
      features_visible: Number.isInteger(plan.features_visible) && plan.features_visible > 0 ? plan.features_visible : PLAN_FEATURES_VISIBLE,
      limit_labels: list<string>(plan.limit_labels),
    }))
    return { current_plan: text(data.current_plan), plans, manage_url: text(data.manage_url) }
  },

  /** GET /subscription/addons */
  async addons(signal?: AbortSignal): Promise<AddonsOverview> {
    return normalizeAddons(await apiRequest<AddonsOverview>('/subscription/addons', { signal }))
  },

  /** POST /subscription/addons/{id}/cancel */
  async cancelAddon(id: number, signal?: AbortSignal): Promise<AddonCancelResult> {
    const data = await apiRequest<AddonCancelResult>(`/subscription/addons/${encodeURIComponent(String(id))}/cancel`, { method: 'POST', body: {}, signal })
    return { ...data, addons: normalizeAddons(data.addons) }
  },

  /** POST /subscription/cancel */
  async cancel(input: CancelInput, signal?: AbortSignal): Promise<CancelResult> {
    const data = await apiRequest<CancelResult>('/subscription/cancel', { method: 'POST', body: { reason: input.reason, note: input.note }, signal })
    return { ...data, subscription: normalizeSubscription(data.subscription) }
  },
}

/**
 * Beheerders en medewerkers hebben toegang via hun rol (hw_get_user_subscription_source):
 * ze betalen niet en kunnen niet afrekenen of capaciteit kopen; de website blokkeert dat ook.
 */
export function isRoleAccess(s: { source: string }): boolean {
  return s.source === 'administrator' || s.source === 'staff'
}
