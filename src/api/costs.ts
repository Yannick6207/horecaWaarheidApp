/**
 * Kostenposten. Endpoints (plugin: includes/api/api-routes-costs.php):
 * - GET  /costs                  lijst (status, week_key, page; 50 per pagina), pending_count, weeks[], can_write, today
 * - POST /costs                  handmatige post toevoegen (start als pending), 201
 * - POST /costs/receipts         gecontroleerde bon toevoegen (bron receipt), 201; zelfde bestand: 200 created false
 * - POST /costs/{id}             pending post wijzigen
 * - POST /costs/{id}/confirm     bevestigen (resolve add|replace, allow_duplicate 0|1)
 * - POST /costs/{id}/reject      weigeren
 * - POST /costs/{id}/reopen      heropenen (terug naar pending)
 * - POST /costs/{id}/delete      verwijderen (handmatige posten en bonnen, can_delete)
 * - POST /costs/confirm          groepsbevestiging: ids (max. 100), resolutions, allow_duplicate_ids
 *
 * Bedragen zijn overal hele centen. Lezen mag altijd; schrijven vraagt
 * financial_input (403 hw_costs_feature_required, can_write in de lijst).
 * Een 409 wordt altijd op code herkend, nooit alleen op de status.
 */
import { apiRequest } from './client'
import { isApiError } from './http'

export const COST_CATEGORIES = ['inkoopkosten', 'personeelskosten', 'huurkosten', 'overige_kosten'] as const
export type CostCategory = (typeof COST_CATEGORIES)[number]

export const COST_STATUSES = ['pending', 'confirmed', 'rejected'] as const
export type CostStatus = (typeof COST_STATUSES)[number]

export type CostLead = 'manual' | 'items'
export type CostResolve = 'add' | 'replace'

/** Zoveel posten mag één groepsbevestiging bevatten. */
export const MAX_BULK_CONFIRM = 100

export interface CostItem {
  id: number
  category: CostCategory
  status: CostStatus
  /** manual, contract, receipt, hours of invoice */
  source: string
  supplier: string
  document_number: string
  description: string
  /** YYYY-MM-DD */
  cost_date: string
  /** Bijv. "2026-W53". */
  week_key: string
  net_cents: number
  vat_cents: number
  gross_cents: number
  /** Btw-uitsplitsing per tarief (bijv. van een bon), of null. */
  vat_lines: CostVatLine[] | null
  /** Alleen bij pending zinvol: er is een post die er sterk op lijkt. */
  possible_duplicate: boolean
  /** Automatisch bevestigd vanuit een contract (vlag auto_confirmed). */
  auto_confirmed: boolean
  /** Contractpost: in dezelfde week staat al een losse post van deze leverancier (vlag cost_overlap). */
  cost_overlap: boolean
  /** Handmatige post: ID's van actieve contracten met dezelfde leverancier en kostensoort (vlag contract_overlap). */
  contract_overlap: number[]
  /** Bij bron contract: het contract; name null als het contract verwijderd is. */
  contract: { id: number; name: string | null } | null
  /** Alleen bij confirmed: telt mee in het weekbedrag (false = handmatig weekbedrag is leidend). null = onbekend (bijv. onder /contracts/{id}/costs). */
  counts: boolean | null
  can_edit: boolean
  can_delete: boolean
  confirmed_at: string | null
  created_at: string | null
  updated_at: string | null
}

/** Eén btw-tarief van een post; samen tellen ze op tot net_cents en vat_cents. */
export interface CostVatLine {
  /** Hele procenten. */
  rate: number
  /** Mag negatief zijn (bijv. statiegeld retour), het totaal van de post niet. */
  net_cents: number
  vat_cents: number
}

export interface CostCategoryWeek {
  leading: CostLead
  /** Handmatig deel (positief) of correctie (negatief) naast de posten; alleen zinvol als de posten leidend zijn. */
  base_cents: number
  /** Som van de bevestigde posten. */
  items_cents: number
  confirmed_count: number
  pending_count: number
  /** Wat nu in de weekpost staat. */
  week_cents: number
  /** Het weekbedrag is op het weekformulier met de hand gewijzigd. */
  changed_by_hand: boolean
}

export interface CostWeek {
  week_key: string
  categories: Record<CostCategory, CostCategoryWeek>
}

export interface CostsOverview {
  items: CostItem[]
  pending_count: number
  total: number
  page: number
  per_page: number
  pages: number
  weeks: CostWeek[]
  can_write: boolean
  /** Vandaag volgens de site, YYYY-MM-DD: de laatste toegestane datum. */
  today: string
}

export interface CostsQuery {
  status?: CostStatus
  week_key?: string
  page?: number
}

export interface CostInput {
  category: CostCategory
  cost_date: string
  net_cents: number
  vat_cents: number
  supplier: string
  document_number: string
  description: string
}

/** Een bon na controle door de gebruiker (POST /costs/receipts). */
export interface ReceiptInput extends CostInput {
  /** sha256 in hex van het originele bestand; hetzelfde bestand geeft geen tweede post. */
  receipt_hash: string
  vat_lines: CostVatLine[]
}

export interface ReceiptSaved extends CostSaved {
  /** false: deze bon stond er al (item is de bestaande post, in welke status ook). */
  created: boolean
}

/** Niet-blokkerende waarschuwing bij opslaan (bijv. contract_overlap). */
export interface CostWarning {
  code: string
  contract_id: number
  contract_name: string
  message: string
}

export interface CostSaved {
  item: CostItem
  week: CostWeek
  warnings: CostWarning[]
}

export interface ConfirmOptions {
  resolve?: CostResolve
  allowDuplicate?: boolean
}

/** Een gevonden post uit 409 hw_costs_possible_duplicate. */
export interface CostDuplicateMatch {
  id: number
  status: string
  supplier: string
  document_number: string
  cost_date: string
  gross_cents: number
}

/** Uit 409 hw_costs_manual_leading. */
export interface CostManualLeading {
  week_key: string
  category: CostCategory | ''
  /** Het huidige weekbedrag. */
  existing_cents: number
  confirmed_cents: number
  confirmed_count: number
  add_cents: number
  replace_cents: number
}

export type CostBulkOutcome = 'confirmed' | 'conflict' | 'duplicate' | 'busy' | 'error'

export interface CostBulkError {
  code: string
  message: string
  data: Record<string, unknown>
}

export interface CostBulkResult {
  id: number
  result: CostBulkOutcome
  item: CostItem | null
  error: CostBulkError | null
}

export interface CostBulkResponse {
  results: CostBulkResult[]
  weeks: CostWeek[]
}

export interface CostBulkRequest {
  ids: number[]
  /** "2026-W53|huurkosten" -> add of replace */
  resolutions?: Record<string, CostResolve>
  allowDuplicateIds?: number[]
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0)
const time = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

export function isCostCategory(value: unknown): value is CostCategory {
  return typeof value === 'string' && (COST_CATEGORIES as readonly string[]).includes(value)
}

function status(value: unknown): CostStatus {
  return value === 'confirmed' || value === 'rejected' ? value : 'pending'
}

/** {id, name} van het contract achter een contractpost, of null. */
function itemContract(raw: unknown): CostItem['contract'] {
  const value = record(raw)
  const id = num(value.id)
  return id > 0 ? { id, name: typeof value.name === 'string' && value.name ? value.name : null } : null
}

const truthy = (value: unknown): boolean => value === true || value === 1 || value === '1'

function vatLine(raw: unknown): CostVatLine {
  const value = record(raw)
  return { rate: num(value.rate), net_cents: num(value.net_cents), vat_cents: num(value.vat_cents) }
}

export function costItem(raw: unknown): CostItem {
  const item = record(raw)
  // review_flags is een lege lijst [] zonder vlaggen en anders een object; record() maakt van [] een leeg object.
  const flags = record(item.review_flags)
  return {
    id: num(item.id),
    category: isCostCategory(item.category) ? item.category : 'overige_kosten',
    status: status(item.status),
    source: str(item.source) || 'manual',
    supplier: str(item.supplier),
    document_number: str(item.document_number),
    description: str(item.description),
    cost_date: str(item.cost_date),
    week_key: str(item.week_key),
    net_cents: num(item.net_cents),
    vat_cents: num(item.vat_cents),
    gross_cents: num(item.gross_cents),
    vat_lines: Array.isArray(item.vat_lines) ? item.vat_lines.map(vatLine) : null,
    possible_duplicate: truthy(flags.possible_duplicate),
    auto_confirmed: truthy(flags.auto_confirmed),
    cost_overlap: truthy(flags.cost_overlap),
    contract_overlap: list(flags.contract_overlap).map(num).filter((id) => id > 0),
    contract: item.contract ? itemContract(item.contract) : null,
    counts: typeof item.counts === 'boolean' ? item.counts : null,
    can_edit: item.can_edit === true,
    can_delete: item.can_delete === true,
    confirmed_at: time(item.confirmed_at),
    created_at: time(item.created_at),
    updated_at: time(item.updated_at),
  }
}

function categoryWeek(raw: unknown): CostCategoryWeek {
  const value = record(raw)
  return {
    leading: value.leading === 'manual' ? 'manual' : 'items',
    base_cents: num(value.base_cents),
    items_cents: num(value.items_cents),
    confirmed_count: num(value.confirmed_count),
    pending_count: num(value.pending_count),
    week_cents: num(value.week_cents),
    changed_by_hand: value.changed_by_hand === true,
  }
}

/** Eén week; weeks is een lijst met week_key, geen object met weeksleutels. */
export function costWeek(raw: unknown): CostWeek {
  const value = record(raw)
  const categories = record(value.categories)
  return {
    week_key: str(value.week_key),
    categories: Object.fromEntries(COST_CATEGORIES.map((category) => [category, categoryWeek(categories[category])])) as Record<CostCategory, CostCategoryWeek>,
  }
}

function bulkError(raw: unknown): CostBulkError | null {
  const value = record(raw)
  return typeof value.code === 'string' && value.code ? { code: value.code, message: str(value.message), data: record(value.data) } : null
}

function bulkOutcome(value: unknown): CostBulkOutcome {
  return value === 'confirmed' || value === 'conflict' || value === 'duplicate' || value === 'busy' ? value : 'error'
}

function duplicateMatches(data: Record<string, unknown>): CostDuplicateMatch[] {
  return list(data.matches).map((raw) => {
    const match = record(raw)
    return {
      id: num(match.id),
      status: str(match.status),
      supplier: str(match.supplier),
      document_number: str(match.document_number),
      cost_date: str(match.cost_date),
      gross_cents: num(match.gross_cents),
    }
  })
}

function manualLeading(data: Record<string, unknown>): CostManualLeading {
  const existing = record(data.existing)
  const items = record(data.items)
  const result = record(data.result)
  return {
    week_key: str(data.week_key),
    category: isCostCategory(data.category) ? data.category : '',
    existing_cents: num(existing.amount_cents),
    confirmed_cents: num(items.confirmed_cents),
    confirmed_count: num(items.count),
    add_cents: num(result.add_cents),
    replace_cents: num(result.replace_cents),
  }
}

/** De gevonden posten bij 409 hw_costs_possible_duplicate, anders null. */
export function costsDuplicate(error: unknown): CostDuplicateMatch[] | null {
  if (!isApiError(error) || error.code !== 'hw_costs_possible_duplicate') return null
  return duplicateMatches(error.details ?? {})
}

/** De keuze bij 409 hw_costs_manual_leading, anders null. */
export function costsManualLeading(error: unknown): CostManualLeading | null {
  if (!isApiError(error) || error.code !== 'hw_costs_manual_leading') return null
  return manualLeading(error.details ?? {})
}

/** Dezelfde gegevens uit een resultaat van de groepsbevestiging. */
export function bulkDuplicateMatches(result: CostBulkResult): CostDuplicateMatch[] {
  return result.error?.code === 'hw_costs_possible_duplicate' ? duplicateMatches(result.error.data) : []
}

export function bulkManualLeading(result: CostBulkResult): CostManualLeading | null {
  return result.error?.code === 'hw_costs_manual_leading' ? manualLeading(result.error.data) : null
}

/** Sleutel voor resolutions: "2026-W53|huurkosten". */
export function resolutionKey(weekKey: string, category: CostCategory | ''): string {
  return `${weekKey}|${category}`
}

function inputBody(input: Partial<CostInput>): Record<string, string | number> {
  const body: Record<string, string | number> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue
    body[key] = typeof value === 'string' ? value.trim() : value
  }
  return body
}

function warning(raw: unknown): CostWarning {
  const value = record(raw)
  return { code: str(value.code), contract_id: num(value.contract_id), contract_name: str(value.contract_name), message: str(value.message) }
}

function saved(raw: unknown): CostSaved {
  const value = record(raw)
  return { item: costItem(value.item), week: costWeek(value.week), warnings: list(value.warnings).map(warning).filter((w) => w.code !== '') }
}

export const costsApi = {
  /** GET /costs */
  async list(query: CostsQuery = {}, signal?: AbortSignal): Promise<CostsOverview> {
    const data = record(await apiRequest<unknown>('/costs', { query: { status: query.status, week_key: query.week_key || undefined, page: query.page && query.page > 1 ? query.page : undefined }, signal }))
    const page = Math.max(1, num(data.page))
    return {
      items: list(data.items).map(costItem),
      pending_count: num(data.pending_count),
      total: num(data.total),
      page,
      per_page: num(data.per_page) || 50,
      pages: Math.max(1, num(data.pages)),
      weeks: list(data.weeks).map(costWeek),
      can_write: data.can_write === true,
      today: str(data.today),
    }
  },

  /** POST /costs. Wordt nooit automatisch herhaald: bij een time-out ververst het scherm de lijst. */
  async create(input: CostInput, signal?: AbortSignal): Promise<CostSaved> {
    return saved(await apiRequest<unknown>('/costs', { method: 'POST', body: inputBody(input), signal }))
  },

  /**
   * POST /costs/receipts. Opnieuw versturen (na een time-out of zonder
   * verbinding) is veilig: dezelfde receipt_hash geeft de bestaande post terug.
   */
  async createReceipt(input: ReceiptInput, signal?: AbortSignal): Promise<ReceiptSaved> {
    const { vat_lines: lines, ...rest } = input
    const raw = record(await apiRequest<unknown>('/costs/receipts', { method: 'POST', body: { ...inputBody(rest), vat_lines: lines }, signal }))
    return { ...saved(raw), created: raw.created !== false }
  },

  /** POST /costs/{id}: alleen een pending post. */
  async update(id: number, input: Partial<CostInput>, signal?: AbortSignal): Promise<CostSaved> {
    return saved(await apiRequest<unknown>(`/costs/${id}`, { method: 'POST', body: inputBody(input), signal }))
  },

  /** POST /costs/{id}/confirm. Gooit een ApiError bij 409 (lees die met costsDuplicate / costsManualLeading). */
  async confirm(id: number, options: ConfirmOptions = {}, signal?: AbortSignal): Promise<CostSaved> {
    const body: Record<string, string> = {}
    if (options.allowDuplicate) body.allow_duplicate = '1'
    if (options.resolve) body.resolve = options.resolve
    return saved(await apiRequest<unknown>(`/costs/${id}/confirm`, { method: 'POST', body, signal }))
  },

  async reject(id: number, signal?: AbortSignal): Promise<CostSaved> {
    return saved(await apiRequest<unknown>(`/costs/${id}/reject`, { method: 'POST', body: {}, signal }))
  },

  async reopen(id: number, signal?: AbortSignal): Promise<CostSaved> {
    return saved(await apiRequest<unknown>(`/costs/${id}/reopen`, { method: 'POST', body: {}, signal }))
  },

  async remove(id: number, signal?: AbortSignal): Promise<void> {
    await apiRequest<unknown>(`/costs/${id}/delete`, { method: 'POST', body: {}, signal })
  },

  /** POST /costs/confirm: maximaal 100 ids per verzoek. */
  async confirmMany(request: CostBulkRequest, signal?: AbortSignal): Promise<CostBulkResponse> {
    if (request.ids.length < 1 || request.ids.length > MAX_BULK_CONFIRM) {
      throw new Error(`confirmMany: 1 tot ${MAX_BULK_CONFIRM} posten per verzoek`)
    }
    const body: Record<string, unknown> = { ids: request.ids }
    if (request.allowDuplicateIds?.length) body.allow_duplicate_ids = request.allowDuplicateIds
    if (request.resolutions && Object.keys(request.resolutions).length) body.resolutions = request.resolutions
    const data = record(await apiRequest<unknown>('/costs/confirm', { method: 'POST', body, signal }))
    return {
      results: list(data.results).map((raw) => {
        const row = record(raw)
        return { id: num(row.id), result: bulkOutcome(row.result), item: row.item ? costItem(row.item) : null, error: bulkError(row.error) }
      }),
      weeks: list(data.weeks).map(costWeek),
    }
  },
}
