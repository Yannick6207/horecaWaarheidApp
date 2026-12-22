/**
 * Adviezen. Endpoint (plugin: includes/api/api-routes-advice.php):
 * - GET /advice?period=latest|week|month
 *
 * Zelfde berekening en kaarten als de adviespagina op de website. Alleen met het
 * Bearer-token. Bedragen zijn ruwe getallen in euro's; opmaak doet de app.
 */
import { apiRequest } from './client'

export type AdvicePeriod = 'latest' | 'week' | 'month'

export const ADVICE_PERIODS: AdvicePeriod[] = ['latest', 'week', 'month']

/** red, orange of green */
export type AdviceTone = string

export interface AdviceCard {
  tone: AdviceTone
  /** warning of positive */
  category: string
  title: string
  text: string
  /** Bijv. "Hoge impact", "Middel", "Goed". */
  badge: string
  /** Bijv. "Inkoop: 40,0% van omzet". */
  metric: string
  action: string
  /** "Waarom krijg ik dit advies?" (max. 3). */
  reasons: string[]
}

export interface AdvicePriority {
  /** Hoog, Middel of Laag. */
  label: string
  tone: AdviceTone
  title: string
  text: string
}

export interface AdviceSummary {
  /** 0-100, of null zonder invoer. */
  score: number | null
  score_note: string
  focus: string
  positive_count: number
  warning_count: number
}

export interface AdviceFigures {
  omzet: number
  inkoopkosten: number
  personeelskosten: number
  huurkosten: number
  overige_kosten: number
  totale_kosten: number
  brutowinst: number
  nettowinst: number
}

export interface AdvicePercentages {
  winstmarge: number | null
  inkoopkosten: number | null
  personeelskosten: number | null
  huurkosten: number | null
}

export interface AdviceOverview {
  period: AdvicePeriod
  periods: Array<{ key: AdvicePeriod; label: string }>
  /** Bijv. "Week 11 2025 (2 invoeren)". */
  period_label: string
  has_data: boolean
  entry_count: number
  currency: string
  figures: AdviceFigures | null
  percentages: AdvicePercentages | null
  summary: AdviceSummary
  advices: AdviceCard[]
  /** Top 3, waarschuwingen eerst. */
  priorities: AdvicePriority[]
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

export const adviceApi = {
  /** GET /advice?period= */
  async overview(period: AdvicePeriod, signal?: AbortSignal): Promise<AdviceOverview> {
    const data = await apiRequest<AdviceOverview>(`/advice?period=${encodeURIComponent(period)}`, { signal })
    return {
      ...data,
      periods: list(data.periods),
      advices: list<AdviceCard>(data.advices).map((card) => ({ ...card, reasons: list<string>(card.reasons) })),
      priorities: list(data.priorities),
    }
  },
}
