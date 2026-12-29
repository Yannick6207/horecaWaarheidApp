/**
 * Contracten. Endpoints (plugin: includes/api/api-routes-contracts.php):
 * - GET  /contracts                  eigen contracten + verloopwaarschuwingen
 * - POST /contracts                  uploaden (multipart); de analyse loopt op de achtergrond (202)
 * - GET  /contracts/recover          een upload terugvinden via upload_token
 * - GET  /contracts/{id}             één contract met de volledige analyse
 * - GET  /contracts/{id}/status      analysestatus (om te pollen)
 * - POST /contracts/{id}/reanalyse   opnieuw analyseren (202, de server werkt op de achtergrond)
 * - POST /contracts/{id}/delete      naar de prullenbak
 * - GET  /contracts/{id}/preview     het eigen document als PDF (binair)
 * - GET  /contracts/examples[/{key}[/preview]]  voorbeeldcontracten, analyse en PDF
 *
 * Alleen met het Bearer-token. Een contract van iemand anders geeft 404.
 */
import { apiRequest, apiRequestBinary } from './client'
import { isApiError } from './http'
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
  /** Leverancier (contract_leverancier); leeg als die niet bekend is. */
  supplier?: string
  /** Vaste kosten uit dit contract (zie api/contractCosts.ts). */
  costs?: ContractCostsSummary
}

export interface ContractCostsSummary {
  enabled: boolean
  category: string | null
  /** Weekbedrag incl. btw van nu; null zonder bedrag. */
  week_gross_cents: number | null
  needs_running_check: boolean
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
  /** Foutcode bij een mislukte analyse (bijv. analysis_limit_reached); leeg of afwezig zonder fout. */
  error_code?: string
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
  /** Foutcode bij een mislukte analyse (bijv. analysis_limit_reached); leeg of afwezig zonder fout. */
  error_code?: string
  analyzed_at: string | null
}

/** Een voorbeeldcontract (goed of risicovol) om te zien wat de analyse oplevert. */
export interface ExampleContract {
  key: string
  title: string
  label: string
  description: string
  /** green of red */
  tone: string
}

export interface ExampleContractDetail {
  example: ExampleContract
  analysis: ContractAnalysis
}

/** Antwoord van POST /contracts en GET /contracts/recover. */
export interface ContractUploadResult extends ContractStatus {
  contract: ContractSummary
}

/** Zelfde keuzes als het uploadformulier op de website. */
export const CONTRACT_TYPES = ['Onbekend', 'Huur', 'Energie', 'Inkoop', 'Personeel', 'Onderhoud', 'Overig'] as const

/** Zelfde grens als de server (hw_contract_max_upload_size). */
export const MAX_CONTRACT_BYTES = 10 * 1024 * 1024
export const CONTRACT_EXTENSIONS = ['pdf', 'docx', 'txt'] as const
export const CONTRACT_ACCEPT = '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain'

/**
 * Snelle controle vóór het uploaden, met de teksten van de server.
 * De server controleert ook de inhoud; dit is alleen om niet nodeloos te uploaden.
 */
export function contractFileError(file: Pick<File, 'name' | 'size'> | null): string | null {
  if (!file) return 'Upload een PDF, DOCX of TXT bestand.'
  const extension = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  if (!(CONTRACT_EXTENSIONS as readonly string[]).includes(extension)) return 'Alleen PDF, DOCX en TXT bestanden zijn toegestaan.'
  if (file.size <= 0 || file.size > MAX_CONTRACT_BYTES) return 'Upload een bestand van maximaal 10 MB.'
  return null
}

/** Eenmalige sleutel om een upload na een netwerkfout terug te vinden (alleen kleine letters, cijfers en -). */
export function createUploadToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export interface ContractUploadInput {
  file: File
  name?: string
  type?: string
}

/** Zoals de website: tot 8 keer opnieuw zoeken, elke 1,5 seconde. */
export const RECOVER_ATTEMPTS = 8
export const RECOVER_DELAY_MS = 1500

/** Na deze fouten kan het contract toch zijn aangemaakt: dan zoeken via het upload_token. */
function mayHaveReachedServer(error: unknown): boolean {
  return isApiError(error) && (error.status === 0 || error.status >= 500)
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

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

  /**
   * POST /contracts (multipart). 400 hw_contract_invalid (fields.contract_bestand),
   * 403 hw_contract_storage_limit / hw_contract_analysis_limit, 429 na 6 uploads per uur.
   */
  upload(input: ContractUploadInput, uploadToken: string): Promise<ContractUploadResult> {
    const form = new FormData()
    form.append('contract_bestand', input.file, input.file.name)
    if (input.name?.trim()) form.append('contract_naam', input.name.trim())
    if (input.type) form.append('contract_type', input.type)
    form.append('upload_token', uploadToken)
    return apiRequest<ContractUploadResult>('/contracts', { method: 'POST', body: form })
  },

  /** GET /contracts/recover?upload_token= (404 als de upload niet is aangekomen). */
  recover(uploadToken: string, signal?: AbortSignal): Promise<ContractUploadResult> {
    return apiRequest<ContractUploadResult>('/contracts/recover', { query: { upload_token: uploadToken }, signal })
  },

  /**
   * Uploaden, en bij een netwerk- of serverfout het contract terugzoeken via het
   * upload_token (zoals de website). Lukt dat niet, dan de oorspronkelijke fout.
   */
  async uploadWithRecovery(input: ContractUploadInput, options: { attempts?: number; delayMs?: number } = {}): Promise<ContractUploadResult> {
    const uploadToken = createUploadToken()
    try {
      return await contractsApi.upload(input, uploadToken)
    } catch (error) {
      if (!mayHaveReachedServer(error)) throw error
      const attempts = options.attempts ?? RECOVER_ATTEMPTS
      for (let attempt = 0; attempt < attempts; attempt++) {
        if (attempt > 0) await wait(options.delayMs ?? RECOVER_DELAY_MS)
        try {
          return await contractsApi.recover(uploadToken)
        } catch (recoverError) {
          // 404 of een netwerkfout: nog eens proberen. Andere fouten (bijv. 401): stoppen.
          if (!(isApiError(recoverError) && (recoverError.status === 404 || mayHaveReachedServer(recoverError)))) break
        }
      }
      throw error
    }
  },

  /** GET /contracts/{id}/preview: de PDF-bytes. 422 hw_contract_preview_unavailable voor een TXT. */
  preview(id: number, signal?: AbortSignal): Promise<ArrayBuffer> {
    return apiRequestBinary(`/contracts/${id}/preview`, { signal })
  },

  /** GET /contracts/examples */
  async examples(signal?: AbortSignal): Promise<ExampleContract[]> {
    const data = await apiRequest<{ examples?: unknown } | null>('/contracts/examples', { signal })
    return list<ExampleContract>(data?.examples)
  },

  /** GET /contracts/examples/{key}. De eerste keer kan dit even duren (de analyse wordt daarna bewaard). */
  example(key: string, signal?: AbortSignal): Promise<ExampleContractDetail> {
    return apiRequest<ExampleContractDetail>(`/contracts/examples/${encodeURIComponent(key)}`, { signal })
  },

  /** GET /contracts/examples/{key}/preview: de PDF-bytes. */
  examplePreview(key: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    return apiRequestBinary(`/contracts/examples/${encodeURIComponent(key)}/preview`, { signal })
  },

  /** POST /contracts/{id}/delete */
  remove(id: number): Promise<{ status: 'deleted'; contract_id: number; message: string }> {
    return apiRequest(`/contracts/${id}/delete`, { method: 'POST' })
  },
}
