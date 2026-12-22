/**
 * Export en rapport mailen. Endpoints (plugin: includes/api/api-routes-exports.php):
 * - GET  /exports/options  formaten (met available/upgrade_message), periodes,
 *                          sjablonen, standaardkeuzes uit de export-instellingen
 * - GET  /exports?format=&template=&period=&include_*=   het bestand (binair)
 * - POST /exports/mail     de PDF naar het eigen e-mailadres
 *
 * Zelfde export als op de website. Fouten:
 * - 403 hw_export_feature_required (data.feature, data.upgrade_url)
 * - 429 hw_api_rate_limited: 10 exports per minuut, gedeeld met de website; mailen telt mee
 * - 400 rest_invalid_param bij een ongeldige waarde
 * - 500 hw_export_mail_failed als de mail niet verstuurd kon worden
 */
import { apiRequest, apiRequestFile } from './client'

export type ExportFormat = 'pdf' | 'xls' | 'csv' | 'json'

export type ExportTemplate = 'default' | 'kpi'

export interface ExportFormatOption {
  key: ExportFormat
  label: string
  /** false: het pakket heeft dit formaat niet. */
  available: boolean
  /** Tekst van de website, alleen als available false is. */
  upgrade_message: string
}

export interface ExportOption {
  key: string
  label: string
}

export interface ExportSelection {
  format: ExportFormat
  template: ExportTemplate
  period: string
  include_financials: boolean
  include_contracts: boolean
  include_advices: boolean
}

export interface ExportOptions {
  formats: ExportFormatOption[]
  periods: ExportOption[]
  templates: ExportOption[]
  /** Uit de export-instellingen (zonder sjabloon: dat is altijd "default"). */
  defaults: Omit<ExportSelection, 'template'>
  email: string
  upgrade_url: string
}

export interface ExportFile {
  data: ArrayBuffer
  filename: string
  contentType: string
}

export interface ExportMailResult {
  status: 'sent'
  email: string
  template: ExportTemplate
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

const EXTENSIONS: Record<ExportFormat, string> = { pdf: 'pdf', xls: 'xls', csv: 'csv', json: 'json' }

/** De query van een export. Het sjabloon telt alleen bij PDF. */
function exportQuery(selection: ExportSelection, withFormat: boolean): Record<string, string> {
  const query: Record<string, string> = {}
  if (withFormat) query.format = selection.format
  if (!withFormat || selection.format === 'pdf') query.template = selection.template
  query.period = selection.period
  query.include_financials = selection.include_financials ? '1' : '0'
  query.include_contracts = selection.include_contracts ? '1' : '0'
  query.include_advices = selection.include_advices ? '1' : '0'
  return query
}

export const exportsApi = {
  /** GET /exports/options */
  async options(signal?: AbortSignal): Promise<ExportOptions> {
    const data = await apiRequest<ExportOptions>('/exports/options', { signal })
    return {
      ...data,
      formats: list(data.formats),
      periods: list(data.periods),
      templates: list(data.templates),
      defaults: {
        format: data.defaults?.format ?? 'pdf',
        period: data.defaults?.period ?? '',
        include_financials: data.defaults?.include_financials === true,
        include_contracts: data.defaults?.include_contracts === true,
        include_advices: data.defaults?.include_advices === true,
      },
      email: data.email ?? '',
      upgrade_url: data.upgrade_url ?? '',
    }
  },

  /** GET /exports: het bestand, met de naam uit Content-Disposition (of een standaardnaam). */
  async download(selection: ExportSelection, signal?: AbortSignal): Promise<ExportFile> {
    const file = await apiRequestFile('/exports', { query: exportQuery(selection, true), signal })
    return {
      data: file.data,
      filename: file.filename ?? `horecawaarheid-export.${EXTENSIONS[selection.format]}`,
      contentType: file.contentType,
    }
  },

  /** POST /exports/mail: altijd PDF, naar het e-mailadres van het account. */
  mail(selection: ExportSelection, signal?: AbortSignal): Promise<ExportMailResult> {
    const query = exportQuery(selection, false)
    const body = {
      template: query.template,
      period: query.period,
      include_financials: selection.include_financials,
      include_contracts: selection.include_contracts,
      include_advices: selection.include_advices,
    }
    return apiRequest<ExportMailResult>('/exports/mail', { method: 'POST', body, signal })
  },
}
