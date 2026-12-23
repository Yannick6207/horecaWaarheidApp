/**
 * Bedrijfsprofiel. Endpoints (plugin: includes/api/api-routes-profile.php):
 * - GET  /profile  velden met waarden (lege velden: de standaardwaarden van de
 *                  website) en de KPI-richtlijnen voor het horecatype
 * - POST /profile  opslaan, zoals het bewerkformulier; 400 hw_profile_invalid
 *                  met een melding per veld (ApiError.fields)
 *
 * De server valideert en rekent; de app toont alleen.
 */
import { apiRequest } from './client'

/** text, digits, select, integer, money of percentage */
export type ProfileFieldKind = string

export interface ProfileField {
  key: string
  label: string
  kind: ProfileFieldKind
  /** Opgeslagen waarde, bijv. "€ 18.000"; leeg als het veld niet is ingevuld (geen demowaarde). */
  value: string
  /** Waarde voor het invoerveld, bijv. "18000". */
  edit_value: string
  /** Waarde voor de weergave (bij een keuzelijst het label). */
  display_value: string
  options: { key: string; label: string }[]
  maxlength: number | null
  /** Grijs voorbeeld in het lege invoerveld, bijv. "Bijv. Arnhem"; nooit een waarde. */
  placeholder: string
}

export interface GuidelineScale {
  marker: number
  green_start: number
  green_end: number
  orange_start: number
  orange_end: number
  red_start: number
  red_end: number
}

export interface GuidelineRow {
  key: string
  label: string
  /** max (lager is beter) of min (hoger is beter) */
  direction: string
  guideline_label: string
  meaning: string
  importance: string
  calculation: string
  current: number | null
  current_label: string
  difference: string
  guidance: string
  status: string
  /** green, orange, red of neutral */
  tone: string
  scale: GuidelineScale
}

export interface ProfileOverview {
  fields: ProfileField[]
  guidelines: {
    type: string
    type_label: string
    has_latest_entry: boolean
    rows: GuidelineRow[]
  }
  /** Alleen na opslaan. */
  message?: string
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

function normalize(data: ProfileOverview): ProfileOverview {
  return {
    ...data,
    fields: list<ProfileField>(data.fields).map((field) => ({ ...field, options: list(field.options), placeholder: field.placeholder ?? '' })),
    guidelines: {
      type: data.guidelines?.type ?? '',
      type_label: data.guidelines?.type_label ?? '',
      has_latest_entry: data.guidelines?.has_latest_entry === true,
      rows: list(data.guidelines?.rows),
    },
  }
}

export const profileApi = {
  /** GET /profile */
  async get(signal?: AbortSignal): Promise<ProfileOverview> {
    return normalize(await apiRequest<ProfileOverview>('/profile', { signal }))
  },

  /** POST /profile met alle velden (een ontbrekend veld telt als leeg). */
  async save(values: Record<string, string>, signal?: AbortSignal): Promise<ProfileOverview> {
    return normalize(await apiRequest<ProfileOverview>('/profile', { method: 'POST', body: values, signal }))
  },
}
