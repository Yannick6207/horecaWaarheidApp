/**
 * Rapporten. Endpoint (plugin: includes/api/api-routes-reports.php):
 * - GET /reports?period=week|month|quarter|year&anchor=
 *
 * Zelfde cijfers als de rapportpagina op de website, zonder SVG-coördinaten:
 * de app tekent de grafiek zelf uit `rows`. Alleen met het Bearer-token.
 * Bedragen zijn ruwe getallen in euro's; opmaak doet de app.
 */
import { apiRequest } from './client'

export type ReportPeriod = 'week' | 'month' | 'quarter' | 'year'

export const REPORT_PERIODS: ReportPeriod[] = ['week', 'month', 'quarter', 'year']

/** positive, negative of neutral */
export type ReportTrendTone = string

export interface ReportTrend {
  /** Groei in procenten (marge: verschil in procentpunten), of null zonder vergelijking. */
  value: number | null
  /** Bijv. "+16,7%" of "Geen vergelijking". */
  label: string
  tone: ReportTrendTone
}

export interface ReportKpi {
  /** revenue, profit, margin of growth */
  key: string
  label: string
  value: number | null
  /** money, percent of signed_percent */
  format: string
  trend: ReportTrend
}

export interface ReportRow {
  /** Bijv. "2026-12", "2026-W51", "2026-Q4" of "2026". */
  key: string
  /** Bijv. "december 2026". */
  label: string
  /** Bijv. "dec" of "W51", voor de grafiek. */
  short_label: string
  has_data: boolean
  omzet: number
  kosten: number
  nettowinst: number
  winstmarge: number | null
  personeelskosten: number | null
  inkoopkosten: number | null
  /** Sterk, Gezond, Risico of Geen data (tekst van de website). */
  status: string
}

export interface ReportInsight {
  /** trend, margin, cost of team */
  key: string
  /** green, orange of neutral */
  tone: string
  label: string
  title: string
  text: string
  details: string
  confidence: number
}

export interface ReportAnchor {
  key: string
  label: string
}

export interface ReportPeriodOption {
  key: ReportPeriod
  label: string
  /** Oudste eerst, zoals op de website. */
  anchors: ReportAnchor[]
}

export interface ReportsOverview {
  period: ReportPeriod
  /** De gebruikte keuze; een onbekende valt terug op de nieuwste. */
  anchor: string
  periods: ReportPeriodOption[]
  context: { report: string; table: string; chart: string; compare: string }
  has_data: boolean
  currency: string
  comparison: { label: string; has_previous_data: boolean }
  kpis: ReportKpi[]
  /** Nieuwste eerst. */
  rows: ReportRow[]
  insights: ReportInsight[]
  /** ISO 8601, of null. */
  generated_at: string | null
  generated_at_label: string
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

export const reportsApi = {
  /** GET /reports?period=&anchor= (zonder anchor: de nieuwste keuze). */
  async overview(period: ReportPeriod, anchor: string | null, signal?: AbortSignal): Promise<ReportsOverview> {
    const query = new URLSearchParams({ period })
    if (anchor) query.set('anchor', anchor)
    const data = await apiRequest<ReportsOverview>(`/reports?${query.toString()}`, { signal })
    return {
      ...data,
      periods: list<ReportPeriodOption>(data.periods).map((option) => ({ ...option, anchors: list<ReportAnchor>(option.anchors) })),
      kpis: list(data.kpis),
      rows: list(data.rows),
      insights: list(data.insights),
    }
  },
}
