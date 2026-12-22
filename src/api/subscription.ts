/**
 * Abonnement, betalingen, facturen en opzeggen. Endpoints (plugin:
 * includes/api/api-routes-subscription.php):
 * - GET  /subscription                        het blok Mijn abonnement plus het verbruik
 * - GET  /subscription/payments?page=&status=&plan=   betalingsgeschiedenis (10 per pagina)
 * - GET  /invoices?page=&status=              facturen (10 per pagina)
 * - GET  /invoices/{id}/pdf                   de factuur-PDF (alleen de eigenaar, anders 404)
 * - GET  /subscription/cancel-preview         gegevens en teksten van de opzegpagina
 * - POST /subscription/cancel                 reason, note
 *
 * Opzeggen geeft:
 * - 400 hw_cancel_reason_required (data.fields.reason)
 * - 409 hw_subscription_not_cancellable (al opgezegd of geen betaald abonnement)
 * - 429 hw_api_rate_limited (5 per uur, gedeeld met de website)
 * - 502 hw_cancel_provider_failed, 500 hw_cancel_save_failed
 *
 * Let op: GET /subscription doet hetzelfde als Mijn abonnement op de website
 * (hw_ensure_user_subscription_history) en kan dus betaalrecords en facturen
 * aanmaken (open vraag 15c). Kiezen, upgraden en add-ons gaan via de website
 * (manage_url).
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
  /** "Prijs per maand" uit de pakketconfiguratie (open vraag 15d). */
  amount_label: string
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
    if (data.cancellable !== true) return { cancellable: false, message: text((data as { message?: unknown }).message), reasons }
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

  /** POST /subscription/cancel */
  async cancel(input: CancelInput, signal?: AbortSignal): Promise<CancelResult> {
    const data = await apiRequest<CancelResult>('/subscription/cancel', { method: 'POST', body: { reason: input.reason, note: input.note }, signal })
    return { ...data, subscription: normalizeSubscription(data.subscription) }
  },
}
