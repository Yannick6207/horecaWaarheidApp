/**
 * Vaste kosten uit contracten. Endpoints (plugin: includes/api/api-routes-contract-costs.php,
 * README "Vaste kosten uit contracten"):
 * - GET  /contracts/{id}/costs                 instellingen, weekbedrag, laatste 10 posten
 * - POST /contracts/{id}/costs                 aanzetten, uitzetten, instellingen, stopdatum (dry_run)
 * - POST /contracts/{id}/costs/amounts         bedragregel toevoegen of vervangen (dry_run)
 * - POST /contracts/{id}/costs/amounts/delete  bedragregel verwijderen, niet de laatste (dry_run)
 * - POST /contracts/{id}/costs/running         antwoord op "Loopt dit contract nog?"
 * - POST /contracts/{id}/details               contracteinddatum en leverancier (volgt de contractrechten, niet can_write)
 *
 * Bedragen in hele centen. Het weekbedrag rekent de server uit (ook via
 * dry_run); de app rekent het nooit zelf. Lezen mag altijd; schrijven aan de
 * kosten vraagt financial_input (403 hw_contract_costs_feature_required).
 */
import { apiRequest } from './client'
import { costItem, type CostCategory, type CostItem } from './costs'
import { isApiError } from './http'
import type { ContractSummary } from './contracts'

export const CONTRACT_COST_CATEGORIES = ['inkoopkosten', 'huurkosten', 'overige_kosten'] as const satisfies readonly CostCategory[]
export type ContractCostCategory = (typeof CONTRACT_COST_CATEGORIES)[number]

export const CONTRACT_COST_PERIODS = ['week', '4weeks', 'month', 'quarter', 'year'] as const
export type ContractCostPeriod = (typeof CONTRACT_COST_PERIODS)[number]

export interface ContractCostAmount {
  /** YYYY-MM-DD */
  valid_from: string
  period: ContractCostPeriod
  net_cents: number
  vat_cents: number
}

/** Weekbedrag van nu, of van de eerste week als de kosten later beginnen. null = geen bedrag (bijv. na de stopdatum). */
export interface ContractCostWeek {
  week_key: string
  net_cents: number
  vat_cents: number
  gross_cents: number
  cost_date: string
  days: number
  partial: boolean
}

export interface ContractCostError {
  code: string
  message: string
  at: string
}

export interface ContractCostSettings {
  enabled: boolean
  auto_confirm: boolean
  category: ContractCostCategory | ''
  supplier: string
  /** Ingangsdatum = valid_from van de eerste bedragregel; null zonder regels. */
  start_date: string | null
  /** "Kosten stoppen op"; null = geen. */
  stop_date: string | null
  enabled_from: string | null
  amounts: ContractCostAmount[]
  week: ContractCostWeek | null
  last_error: ContractCostError | null
}

/** Uit unchanged_items: een bestaande post die zijn oude bedrag houdt. */
export interface ContractCostUnchanged {
  id: number
  week_key: string
  cost_date: string
  status: string
  net_cents: number
}

export interface ContractCostRejected {
  id: number
  status: 'rejected' | 'error'
  error: string | null
}

export interface ContractCosts {
  contract_id: number
  contract_type: string
  /** false: dit contracttype (Personeel) kan nog geen vaste kosten hebben. */
  supported: boolean
  can_write: boolean
  categories: ContractCostCategory[]
  default_category: ContractCostCategory
  periods: ContractCostPeriod[]
  contract_end_date: string | null
  needs_running_check: boolean
  today: string
  costs: ContractCostSettings
  /** Laatste 10 posten; counts is hier altijd null (onbekend). */
  items: CostItem[]
  dry_run: boolean
  rejected: ContractCostRejected[]
  unchanged_items: ContractCostUnchanged[]
}

/** Een post uit 409 hw_contract_costs_after_end. */
export interface AfterEndItem {
  id: number
  week_key: string
  cost_date: string
  status: string
  net_cents: number
  /** true: de week heeft ook dagen tot en met de stopdatum; niet te weigeren, wel in Kosten aan te passen. */
  partial: boolean
  /** Bij partial: het bedrag tot en met de stopdatum; anders 0. */
  proposed_net_cents: number
}

export interface AfterEnd {
  stop_date: string
  items: AfterEndItem[]
}

export type AfterEndChoice = { after_end: 'keep' } | { after_end: 'reject'; reject_ids: number[] }

export interface ContractCostsUpdate {
  enabled?: boolean
  auto_confirm?: boolean
  category?: ContractCostCategory
  supplier?: string
  /** Lege tekst = geen stopdatum. */
  stop_date?: string
  amount?: ContractCostAmount
}

export interface ContractRunningAnswer {
  running: boolean
  /** Bij ja: optioneel een nieuwe contracteinddatum. */
  end_date?: string
  /** Bij nee: "Kosten stoppen op". */
  stop_date?: string
}

export interface ContractDetailsInput {
  /** Lege tekst = geen einddatum. */
  end_date?: string
  supplier?: string
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const date = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

export function isContractCostCategory(value: unknown): value is ContractCostCategory {
  return typeof value === 'string' && (CONTRACT_COST_CATEGORIES as readonly string[]).includes(value)
}

export function isContractCostPeriod(value: unknown): value is ContractCostPeriod {
  return typeof value === 'string' && (CONTRACT_COST_PERIODS as readonly string[]).includes(value)
}

function amount(raw: unknown): ContractCostAmount {
  const row = record(raw)
  return { valid_from: str(row.valid_from), period: isContractCostPeriod(row.period) ? row.period : 'month', net_cents: num(row.net_cents), vat_cents: num(row.vat_cents) }
}

function week(raw: unknown): ContractCostWeek | null {
  if (!raw || typeof raw !== 'object') return null
  const value = record(raw)
  return {
    week_key: str(value.week_key),
    net_cents: num(value.net_cents),
    vat_cents: num(value.vat_cents),
    gross_cents: num(value.gross_cents),
    cost_date: str(value.cost_date),
    days: num(value.days),
    partial: value.partial === true,
  }
}

function lastError(raw: unknown): ContractCostError | null {
  const value = record(raw)
  return typeof value.code === 'string' && value.code ? { code: value.code, message: str(value.message), at: str(value.at) } : null
}

function settings(raw: unknown): ContractCostSettings {
  const value = record(raw)
  return {
    enabled: value.enabled === true,
    auto_confirm: value.auto_confirm !== false,
    category: isContractCostCategory(value.category) ? value.category : '',
    supplier: str(value.supplier),
    start_date: date(value.start_date),
    stop_date: date(value.stop_date),
    enabled_from: date(value.enabled_from),
    amounts: list(value.amounts).map(amount),
    week: week(value.week),
    last_error: lastError(value.last_error),
  }
}

export function contractCosts(raw: unknown): ContractCosts {
  const data = record(raw)
  const categories = list(data.categories).filter(isContractCostCategory)
  const periods = list(data.periods).filter(isContractCostPeriod)
  return {
    contract_id: num(data.contract_id),
    contract_type: str(data.contract_type),
    supported: data.supported !== false,
    can_write: data.can_write === true,
    categories: categories.length ? categories : [...CONTRACT_COST_CATEGORIES],
    default_category: isContractCostCategory(data.default_category) ? data.default_category : 'overige_kosten',
    periods: periods.length ? periods : [...CONTRACT_COST_PERIODS],
    contract_end_date: date(data.contract_end_date),
    needs_running_check: data.needs_running_check === true,
    today: str(data.today),
    costs: settings(data.costs),
    // counts komt hier als null: onbekend, dus nooit "Telt niet mee" tonen.
    items: list(data.items).map(costItem),
    dry_run: data.dry_run === true,
    rejected: list(data.rejected).map((row) => {
      const value = record(row)
      return { id: num(value.id), status: value.status === 'rejected' ? 'rejected' : 'error', error: typeof value.error === 'string' && value.error ? value.error : null }
    }),
    unchanged_items: list(data.unchanged_items).map((row) => {
      const value = record(row)
      return { id: num(value.id), week_key: str(value.week_key), cost_date: str(value.cost_date), status: str(value.status), net_cents: num(value.net_cents) }
    }),
  }
}

/** Gegevens bij 409 hw_contract_costs_after_end, anders null. */
export function contractCostsAfterEnd(error: unknown): AfterEnd | null {
  if (!isApiError(error) || error.code !== 'hw_contract_costs_after_end') return null
  const data = error.details ?? {}
  return {
    stop_date: str(data.stop_date),
    items: list(data.items).map((row) => {
      const value = record(row)
      return {
        id: num(value.id),
        week_key: str(value.week_key),
        cost_date: str(value.cost_date),
        status: str(value.status),
        net_cents: num(value.net_cents),
        partial: value.partial === true,
        proposed_net_cents: num(value.proposed_net_cents),
      }
    }),
  }
}

function choiceBody(choice?: AfterEndChoice): Record<string, unknown> {
  if (!choice) return {}
  return choice.after_end === 'reject' ? { after_end: 'reject', reject_ids: choice.reject_ids } : { after_end: 'keep' }
}

function amountBody(row: ContractCostAmount): Record<string, unknown> {
  return { valid_from: row.valid_from, period: row.period, net_cents: row.net_cents, vat_cents: row.vat_cents }
}

export function updateBody(input: ContractCostsUpdate, choice?: AfterEndChoice, dryRun = false): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  if (input.enabled !== undefined) body.enabled = input.enabled ? 1 : 0
  if (input.auto_confirm !== undefined) body.auto_confirm = input.auto_confirm ? 1 : 0
  if (input.category !== undefined) body.category = input.category
  if (input.supplier !== undefined) body.supplier = input.supplier.trim()
  if (input.stop_date !== undefined) body.stop_date = input.stop_date.trim()
  if (input.amount) Object.assign(body, amountBody(input.amount))
  Object.assign(body, choiceBody(choice))
  if (dryRun) body.dry_run = 1
  return body
}

export const contractCostsApi = {
  async get(id: number, signal?: AbortSignal): Promise<ContractCosts> {
    return contractCosts(await apiRequest<unknown>(`/contracts/${id}/costs`, { signal }))
  },

  /** POST /contracts/{id}/costs. Gooit 409 hw_contract_costs_after_end (lees met contractCostsAfterEnd). */
  async update(id: number, input: ContractCostsUpdate, options: { choice?: AfterEndChoice; dryRun?: boolean; signal?: AbortSignal } = {}): Promise<ContractCosts> {
    return contractCosts(await apiRequest<unknown>(`/contracts/${id}/costs`, { method: 'POST', body: updateBody(input, options.choice, options.dryRun), signal: options.signal }))
  },

  async addAmount(id: number, row: ContractCostAmount, options: { dryRun?: boolean; signal?: AbortSignal } = {}): Promise<ContractCosts> {
    const body = amountBody(row)
    if (options.dryRun) body.dry_run = 1
    return contractCosts(await apiRequest<unknown>(`/contracts/${id}/costs/amounts`, { method: 'POST', body, signal: options.signal }))
  },

  /** POST in plaats van DELETE vanwege CORS. 409 hw_contract_costs_last_amount bij de laatste regel. */
  async deleteAmount(id: number, validFrom: string, options: { dryRun?: boolean; signal?: AbortSignal } = {}): Promise<ContractCosts> {
    const body: Record<string, unknown> = { valid_from: validFrom }
    if (options.dryRun) body.dry_run = 1
    return contractCosts(await apiRequest<unknown>(`/contracts/${id}/costs/amounts/delete`, { method: 'POST', body, signal: options.signal }))
  },

  async running(id: number, answer: ContractRunningAnswer, options: { choice?: AfterEndChoice; signal?: AbortSignal } = {}): Promise<ContractCosts> {
    const body: Record<string, unknown> = { running: answer.running ? 1 : 0 }
    if (answer.running && answer.end_date?.trim()) body.end_date = answer.end_date.trim()
    if (!answer.running && answer.stop_date?.trim()) body.stop_date = answer.stop_date.trim()
    Object.assign(body, choiceBody(options.choice))
    return contractCosts(await apiRequest<unknown>(`/contracts/${id}/costs/running`, { method: 'POST', body, signal: options.signal }))
  },

  /** POST /contracts/{id}/details. Werkt ook zonder can_write. */
  async details(id: number, input: ContractDetailsInput, signal?: AbortSignal): Promise<ContractSummary> {
    const body: Record<string, unknown> = {}
    if (input.end_date !== undefined) body.end_date = input.end_date.trim()
    if (input.supplier !== undefined) body.supplier = input.supplier.trim()
    const data = record(await apiRequest<unknown>(`/contracts/${id}/details`, { method: 'POST', body, signal }))
    return data.contract as ContractSummary
  },
}
