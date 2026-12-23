/**
 * Kassakoppelingen. Endpoints (plugin: includes/api/api-routes-pos.php):
 * - GET  /pos/providers                 kassa's en de velden van hun koppelscherm, plus can_use
 * - GET  /pos/connections               eigen koppelingen (zonder inloggegevens), can_use, max_connections
 * - POST /pos/connections               aanmaken en meteen testen: 201 met connection en test
 * - POST /pos/connections/{id}          wijzigen; bij nieuwe inloggegevens ook test
 * - POST /pos/connections/{id}/delete   verwijderen (dagregistraties blijven staan)
 * - POST /pos/connections/{id}/test     verbinding testen
 * - POST /pos/connections/{id}/import   omzet ophalen voor from t/m to (max. 31 dagen)
 * - GET  /pos/connections/{id}/revenue  opgehaalde omzet met sync_status per dag (max. 92 dagen)
 *
 * Lezen en verwijderen mag altijd; aanmaken, wijzigen, testen en importeren
 * vereisen het pakket Plus of Pro (403 hw_pos_feature_required). Testen en
 * importeren mogen eens per minuut per koppeling (429 met retryAfter).
 * Een fout van de kassa zelf is geen HTTP-fout maar ok: false met error.
 * Inloggegevens gaan alleen heen; de server geeft ze nooit terug.
 */
import { apiRequest } from './client'

/** secret (nooit teruggegeven; leeg bij wijzigen = opgeslagen waarde houden), text of select */
export type PosFieldType = 'secret' | 'text' | 'select'

export interface PosField {
  key: string
  label: string
  type: PosFieldType
  required: boolean
  /** Alleen bij select. */
  options: string[]
}

export interface PosProvider {
  id: string
  label: string
  fields: PosField[]
}

export interface PosError {
  code: string
  message: string
}

/** active, error of disabled */
export type PosConnectionStatus = string

export interface PosConnection {
  id: number
  provider: string
  provider_label: string
  /** false als deze kassa niet meer wordt ondersteund (bijv. de testkassa staat uit). */
  provider_available: boolean
  label: string
  external_location_id: string
  status: PosConnectionStatus
  status_label: string
  /** Alleen bij status error. */
  last_error: PosError | null
  /** ISO 8601 (UTC), of null. */
  last_attempt_at: string | null
  last_success_at: string | null
  created_at: string | null
  updated_at: string | null
}

export interface PosTestResult {
  ok: boolean
  error: PosError | null
}

export interface PosProvidersOverview {
  can_use: boolean
  providers: PosProvider[]
}

export interface PosConnectionsOverview {
  can_use: boolean
  max_connections: number
  connections: PosConnection[]
}

export interface PosSavedConnection {
  connection: PosConnection
  /** Bij aanmaken altijd; bij wijzigen alleen als er nieuwe inloggegevens waren. */
  test: PosTestResult | null
}

export interface PosImportDay {
  /** YYYY-MM-DD */
  date: string
  ok: boolean
  sync_status: string | null
  sync_status_label: string | null
  error: PosError | null
}

export interface PosImportResult {
  ok: boolean
  from: string
  to: string
  imported: number
  failed: number
  days: PosImportDay[]
  connection: PosConnection
}

export interface PosVatLine {
  /** Honderdsten van procenten: 9% = 900. */
  rate: number
  gross_cents: number
  net_cents: number
  vat_cents: number
}

export interface PosRevenueDay {
  date: string
  gross_cents: number
  net_cents: number
  vat_cents: number
  vat_lines: PosVatLine[]
  /** synced, no_revenue, skipped_manual, deleted_by_user, legacy_week, unsupported_rate, locked, failed of leeg */
  sync_status: string
  sync_status_label: string
  synced_at: string | null
  imported_at: string | null
  updated_at: string | null
}

export interface PosRevenueOverview {
  connection_id: number
  from: string
  to: string
  /** Nieuwste eerst; dagen zonder import ontbreken. */
  days: PosRevenueDay[]
}

export interface PosConnectionInput {
  provider: string
  label: string
  external_location_id: string
  credentials: Record<string, string>
}

/** Alleen meegestuurde velden worden gewijzigd. */
export interface PosConnectionChanges {
  label?: string
  external_location_id?: string
  status?: 'active' | 'disabled'
  credentials?: Record<string, string>
}

export interface PosPeriod {
  from: string
  to: string
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const time = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

function error(value: unknown): PosError | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  return typeof raw.code === 'string' && raw.code ? { code: raw.code, message: str(raw.message) } : null
}

function field(raw: PosField): PosField {
  const type: PosFieldType = raw.type === 'secret' || raw.type === 'select' ? raw.type : 'text'
  return { key: str(raw.key), label: str(raw.label) || str(raw.key), type, required: raw.required === true, options: list<string>(raw.options).map(String) }
}

function connection(raw: PosConnection): PosConnection {
  return {
    id: num(raw.id),
    provider: str(raw.provider),
    provider_label: str(raw.provider_label) || str(raw.provider),
    provider_available: raw.provider_available !== false,
    label: str(raw.label),
    external_location_id: str(raw.external_location_id),
    status: str(raw.status),
    status_label: str(raw.status_label),
    last_error: error(raw.last_error),
    last_attempt_at: time(raw.last_attempt_at),
    last_success_at: time(raw.last_success_at),
    created_at: time(raw.created_at),
    updated_at: time(raw.updated_at),
  }
}

function testResult(raw: unknown): PosTestResult | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  return { ok: value.ok === true, error: error(value.error) }
}

type SavedResponse = { connection: PosConnection; test?: unknown }

function saved(raw: SavedResponse): PosSavedConnection {
  return { connection: connection(raw.connection), test: testResult(raw.test) }
}

function revenueDay(raw: PosRevenueDay): PosRevenueDay {
  return {
    date: str(raw.date),
    gross_cents: num(raw.gross_cents),
    net_cents: num(raw.net_cents),
    vat_cents: num(raw.vat_cents),
    vat_lines: list<PosVatLine>(raw.vat_lines).map((line) => ({
      rate: num(line.rate),
      gross_cents: num(line.gross_cents),
      net_cents: num(line.net_cents),
      vat_cents: num(line.vat_cents),
    })),
    sync_status: str(raw.sync_status),
    sync_status_label: str(raw.sync_status_label),
    synced_at: time(raw.synced_at),
    imported_at: time(raw.imported_at),
    updated_at: time(raw.updated_at),
  }
}

export const posApi = {
  /** GET /pos/providers */
  async providers(signal?: AbortSignal): Promise<PosProvidersOverview> {
    const data = await apiRequest<PosProvidersOverview>('/pos/providers', { signal })
    return {
      can_use: data.can_use === true,
      providers: list<PosProvider>(data.providers).map((provider) => ({
        id: str(provider.id),
        label: str(provider.label) || str(provider.id),
        fields: list<PosField>(provider.fields).map(field),
      })),
    }
  },

  /** GET /pos/connections */
  async connections(signal?: AbortSignal): Promise<PosConnectionsOverview> {
    const data = await apiRequest<PosConnectionsOverview>('/pos/connections', { signal })
    return {
      can_use: data.can_use === true,
      max_connections: num(data.max_connections),
      connections: list<PosConnection>(data.connections).map(connection),
    }
  },

  /** POST /pos/connections: aanmaken en meteen testen. */
  async create(input: PosConnectionInput, signal?: AbortSignal): Promise<PosSavedConnection> {
    return saved(await apiRequest<SavedResponse>('/pos/connections', { method: 'POST', body: input, signal }))
  },

  /** POST /pos/connections/{id}: alleen de meegegeven velden. */
  async update(id: number, changes: PosConnectionChanges, signal?: AbortSignal): Promise<PosSavedConnection> {
    return saved(await apiRequest<SavedResponse>(`/pos/connections/${id}`, { method: 'POST', body: changes, signal }))
  },

  /** POST /pos/connections/{id}/delete */
  async remove(id: number, signal?: AbortSignal): Promise<void> {
    await apiRequest(`/pos/connections/${id}/delete`, { method: 'POST', body: {}, signal })
  },

  /** POST /pos/connections/{id}/test */
  async test(id: number, signal?: AbortSignal): Promise<PosTestResult & { connection: PosConnection }> {
    const data = await apiRequest<{ ok: boolean; error: unknown; connection: PosConnection }>(`/pos/connections/${id}/test`, { method: 'POST', body: {}, signal })
    return { ok: data.ok === true, error: error(data.error), connection: connection(data.connection) }
  },

  /** POST /pos/connections/{id}/import voor from t/m to. */
  async importRevenue(id: number, period: PosPeriod, signal?: AbortSignal): Promise<PosImportResult> {
    const data = await apiRequest<PosImportResult>(`/pos/connections/${id}/import`, { method: 'POST', body: { from: period.from, to: period.to }, signal })
    return {
      ok: data.ok === true,
      from: str(data.from),
      to: str(data.to),
      imported: num(data.imported),
      failed: num(data.failed),
      days: list<PosImportDay>(data.days).map((day) => ({
        date: str(day.date),
        ok: day.ok === true,
        sync_status: typeof day.sync_status === 'string' ? day.sync_status : null,
        sync_status_label: typeof day.sync_status_label === 'string' ? day.sync_status_label : null,
        error: error(day.error),
      })),
      connection: connection(data.connection),
    }
  },

  /** GET /pos/connections/{id}/revenue; zonder periode de laatste 14 dagen. */
  async revenue(id: number, period?: PosPeriod, signal?: AbortSignal): Promise<PosRevenueOverview> {
    const data = await apiRequest<PosRevenueOverview>(`/pos/connections/${id}/revenue`, { query: period ? { from: period.from, to: period.to } : undefined, signal })
    return { connection_id: num(data.connection_id), from: str(data.from), to: str(data.to), days: list<PosRevenueDay>(data.days).map(revenueDay) }
  },
}
