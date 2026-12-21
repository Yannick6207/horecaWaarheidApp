/**
 * Contracten. Endpoints (plugin: includes/api/api-routes-contracts.php):
 * - GET  /contracts                  eigen contracten + verloopwaarschuwingen
 * - GET  /contracts/{id}             één contract met de volledige analyse
 * - GET  /contracts/{id}/status      analysestatus (om te pollen)
 * - POST /contracts/{id}/reanalyse   opnieuw analyseren (202, de server werkt op de achtergrond)
 * - POST /contracts/{id}/delete      naar de prullenbak
 *
 * Alleen met het Bearer-token. Een contract van iemand anders geeft 404.
 */
import { apiRequest } from './client'
import type { Subscription } from './types'

/** missing = nog nooit geanalyseerd. */
export type AnalysisStatus = 'processing' | 'completed' | 'failed' | 'missing' | (string & {})
/** Genormaliseerd risico; leeg als het onbekend is. */
export type RiskKey = 'laag' | 'middel' | 'hoog' | ''

export interface ContractSummary {
  id: number
  name: string
  type: string
  /** Actief, Loopt af, Verlopen of Concept (Verlopen als de einddatum voorbij is). */
  status: string
  status_key: string
  risk: string
  risk_key: RiskKey
  /** YYYY-MM-DD, of null voor een doorlopend contract. */
  end_date: string | null
  /** Negatief als het contract verlopen is. */
  days_until_end: number | null
  /** 0–100, of null zonder analyse. */
  score: number | null
  analysis_status: AnalysisStatus
  created_at: string | null
}

export interface ExpiryAlert {
  id: number
  name: string
  /** Dagen tot de einddatum; negatief = verlopen. */
  days: number
}

export interface ContractsList {
  contracts: ContractSummary[]
  expiry_alerts: ExpiryAlert[]
  can_reanalyse: boolean
  /** Leeg, of een melding over de opslag- of analyselimiet. */
  limit_notice: string
  subscription: Subscription | null
}

export interface AnalysisItem {
  title: string
  description: string
  priority: string
  priority_label: string
  finding?: string
  advice?: string
}

export interface ChecklistItem {
  point: string
  status: string
  status_label: string
  finding: string
  advice: string
  priority: string
  priority_label: string
}

export interface ContractAnalysis {
  status: AnalysisStatus
  error: string
  score: number | null
  risk: string
  risk_key: RiskKey
  summary: string
  confidence: number | null
  clauses_reviewed: number | null
  /** ISO 8601, of null. */
  analyzed_at: string | null
  /** True: de oude analyse heeft geen betrouwbare tijd; opnieuw analyseren wordt aangeraden. */
  analyzed_at_requires_reanalysis: boolean
  points: AnalysisItem[]
  positive_points: AnalysisItem[]
  hidden_risks: AnalysisItem[]
  advice_items: AnalysisItem[]
  missing_parts: AnalysisItem[]
  main_risks: AnalysisItem[]
  improvement_advice: AnalysisItem[]
  checklist_control: ChecklistItem[]
}

export interface ContractDetail {
  contract: ContractSummary
  analysis: ContractAnalysis
  can_reanalyse: boolean
}

export interface ContractStatus {
  contract_id: number
  status: AnalysisStatus
  error: string
  analyzed_at: string | null
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

export const contractsApi = {
  /** GET /contracts */
  async list(signal?: AbortSignal): Promise<ContractsList> {
    const data = await apiRequest<Partial<ContractsList> | null>('/contracts', { signal })
    return {
      contracts: list<ContractSummary>(data?.contracts),
      expiry_alerts: list<ExpiryAlert>(data?.expiry_alerts),
      can_reanalyse: data?.can_reanalyse === true,
      limit_notice: typeof data?.limit_notice === 'string' ? data.limit_notice : '',
      subscription: data?.subscription ?? null,
    }
  },

  /** GET /contracts/{id} */
  detail(id: number, signal?: AbortSignal): Promise<ContractDetail> {
    return apiRequest<ContractDetail>(`/contracts/${id}`, { signal })
  },

  /** GET /contracts/{id}/status (max. 120 per minuut). */
  status(id: number, signal?: AbortSignal): Promise<ContractStatus> {
    return apiRequest<ContractStatus>(`/contracts/${id}/status`, { signal })
  },

  /** POST /contracts/{id}/reanalyse. 403 hw_contract_analysis_limit, 429 na 5 pogingen per uur. */
  reanalyse(id: number): Promise<ContractStatus> {
    return apiRequest<ContractStatus>(`/contracts/${id}/reanalyse`, { method: 'POST' })
  },

  /** POST /contracts/{id}/delete */
  remove(id: number): Promise<{ status: 'deleted'; contract_id: number; message: string }> {
    return apiRequest(`/contracts/${id}/delete`, { method: 'POST' })
  },
}
