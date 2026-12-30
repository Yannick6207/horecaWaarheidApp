/**
 * Financiële invoer. Endpoints (plugin: includes/api/api-routes-financial.php):
 * - GET  /financial            eigen dag- en weekregistraties
 * - POST /financial/preview    doorrekening zonder opslaan (de app rekent zelf niets uit)
 * - POST /financial/entries    opslaan; bij een bestaande dagregistratie 409 met een keuze
 *
 * Weekkosten: met duplicate_action=add telt de server de bedragen op bij de
 * opgeslagen kosten van die week (een nieuwe aankoop of rekening), zonder keuze
 * of met replace vervangt hij ze. Een leeg kostenveld telt als 0; minstens één
 * kostenveld is verplicht (veldfout `kosten`).
 *
 * Alleen met het Bearer-token. Bedragen zijn ruwe getallen in euro's; omzet is
 * exclusief btw, de velden *_inclusief zijn wat de gebruiker invoerde.
 */
import { apiRequest } from './client'
import { isApiError } from './http'

export type FinancialMode = 'daily' | 'weekly'
export type DuplicateAction = 'add' | 'replace' | 'delete'

export const REVENUE_FIELDS = ['omzet_0_btw', 'omzet_9_btw', 'omzet_21_btw'] as const
export const COST_FIELDS = ['inkoopkosten', 'personeelskosten', 'huurkosten', 'overige_kosten'] as const

export type RevenueField = (typeof REVENUE_FIELDS)[number]
export type CostField = (typeof COST_FIELDS)[number]
export type AmountField = RevenueField | CostField

export interface DayRevenue {
  omzet_0_btw_inclusief: number
  omzet_9_btw_inclusief: number
  omzet_21_btw_inclusief: number
  /** Excl. btw. */
  omzet: number
}

export interface DailyRegistration extends DayRevenue {
  /** YYYY-MM-DD */
  date: string
  /** Bijv. "2025-W11". */
  week_key: string
}

export type WeekCosts = Record<CostField, number>

export interface WeekRegistration {
  week_key: string
  label: string
  /** Maandag van de week, YYYY-MM-DD. */
  start_date: string
  /** Som van de dagomzet (excl. btw). */
  omzet: number
  /** De laatst gewijzigde weekkosten, of null als die er nog niet zijn. */
  costs: WeekCosts | null
}

export interface FinancialOverview {
  currency: string
  /** Vandaag volgens de site, YYYY-MM-DD. */
  today: string
  current_week_key: string
  /** False: alleen dagomzet (zonder de feature financial_input). */
  can_use_weekly: boolean
  /** Nieuwste eerst. */
  daily: DailyRegistration[]
  /** Nieuwste eerst. */
  weeks: WeekRegistration[]
}

export interface FinancialPreview {
  invoer_mode: FinancialMode
  invoer_datum: string
  week_key: string
  periode: string
  has_existing_day: boolean
  figures: {
    dagomzet: number
    weekomzet: number
    inkoopkosten: number
    personeelskosten: number
    huurkosten: number
    overige_kosten: number
    totale_kosten: number
    brutowinst: number
    nettowinst: number
  }
  /** Null als er geen omzet is. */
  percentages: {
    brutowinstmarge: number | null
    winstmarge: number | null
    inkoopkosten: number | null
    personeelskosten: number | null
    huurkosten: number | null
  }
  /** Veldfouten; ongeldige velden telden in de berekening als 0. */
  fields: Record<string, string>
}

export type SaveResult =
  | { status: 'saved'; created: boolean; message: string; entry_id: number; week_key: string }
  | { status: 'deleted'; message: string; date: string }

/** Invoer zoals in het formulier: bedragen als tekst, de server parseert (ook komma's). */
export interface FinancialInput {
  mode: FinancialMode
  /** YYYY-MM-DD */
  date: string
  amounts: Partial<Record<AmountField, string>>
}

/** Uit een 409 hw_financial_duplicate. */
export interface FinancialDuplicate {
  date: string
  existing: DayRevenue | null
  actions: DuplicateAction[]
}

function toBody(input: FinancialInput, action?: DuplicateAction): Record<string, string> {
  const fields: readonly AmountField[] = input.mode === 'daily' ? REVENUE_FIELDS : COST_FIELDS
  const body: Record<string, string> = { invoer_mode: input.mode, invoer_datum: input.date }
  for (const field of fields) body[field] = (input.amounts[field] ?? '').trim()
  if (action) body.duplicate_action = action
  return body
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** De keuze bij een bestaande dagregistratie, of null als de fout iets anders is. */
export function financialDuplicate(error: unknown): FinancialDuplicate | null {
  if (!isApiError(error) || error.status !== 409 || error.code !== 'hw_financial_duplicate') return null
  const data = error.details ?? {}
  const raw = typeof data.existing === 'object' && data.existing !== null ? (data.existing as Record<string, unknown>) : null
  const actions = Array.isArray(data.actions)
    ? data.actions.filter((a): a is DuplicateAction => a === 'add' || a === 'replace' || a === 'delete')
    : []
  return {
    date: typeof data.date === 'string' ? data.date : '',
    existing: raw
      ? {
          omzet_0_btw_inclusief: num(raw.omzet_0_btw_inclusief),
          omzet_9_btw_inclusief: num(raw.omzet_9_btw_inclusief),
          omzet_21_btw_inclusief: num(raw.omzet_21_btw_inclusief),
          omzet: num(raw.omzet),
        }
      : null,
    actions: actions.length ? actions : ['add', 'replace', 'delete'],
  }
}

export const financialApi = {
  /** GET /financial */
  async overview(signal?: AbortSignal): Promise<FinancialOverview> {
    const data = await apiRequest<Partial<FinancialOverview> | null>('/financial', { signal })
    return {
      currency: data?.currency ?? 'EUR',
      today: data?.today ?? '',
      current_week_key: data?.current_week_key ?? '',
      can_use_weekly: data?.can_use_weekly === true,
      daily: Array.isArray(data?.daily) ? data.daily : [],
      weeks: Array.isArray(data?.weeks) ? data.weeks : [],
    }
  },

  /**
   * POST /financial/preview: rekent, slaat niets op. Met action 'add' bij
   * weekkosten rekent de server met opgeslagen + ingevoerde kosten.
   */
  async preview(input: FinancialInput, signal?: AbortSignal, action?: DuplicateAction): Promise<FinancialPreview> {
    const data = await apiRequest<FinancialPreview>('/financial/preview', { method: 'POST', body: toBody(input, action), signal })
    const fields = data.fields && typeof data.fields === 'object' && !Array.isArray(data.fields) ? data.fields : {}
    return { ...data, fields }
  },

  /**
   * POST /financial/entries. Gooit een ApiError bij 400 (fields), 403
   * (hw_financial_feature_required), 404 (hw_financial_not_found) en 409
   * (hw_financial_duplicate; lees die met financialDuplicate()).
   */
  save(input: FinancialInput, action?: DuplicateAction): Promise<SaveResult> {
    return apiRequest<SaveResult>('/financial/entries', { method: 'POST', body: toBody(input, action) })
  },
}
