/**
 * Instellingen. Endpoints (plugin: includes/api/api-routes-settings.php):
 * - GET  /settings                meldingen, beveiliging en export, met de
 *                                 keuzelijsten en de status van de laatste mails
 * - POST /settings/notifications  kpi (de KPI-mail gaat altijd direct; contract-
 *                                 en adviesmeldingen en de frequentie zijn weg,
 *                                 open vraag 14b-d)
 * - POST /settings/security       login_email, two_factor (session_timeout laat
 *                                 de app weg: dan blijft de opgeslagen waarde staan;
 *                                 de website past hem toe, de app-tokens niet)
 * - POST /settings/export         default_period, default_format, include_*
 *
 * Elke POST geeft alle instellingen terug, met `message`. Een ontbrekende of
 * ongeldige waarde geeft 400. De server bewaart via dezelfde functies als de
 * pagina's Meldingen, Beveiliging en Export-instellingen op de website.
 */
import { apiRequest } from './client'

export interface SettingsOption {
  key: string
  label: string
}

/** Laatste KPI-, 2FA- of loginmail, of null als er nog geen is geprobeerd. */
export interface MailStatus {
  /** sent, failed, skipped_frequency (alleen KPI, van vóór open vraag 14) of leeg */
  status: string
  /** Tekst van de website, bijv. "Verzonden". */
  label: string
  /** ISO 8601, of null. */
  time: string | null
  /** Bijv. "20-12-2026 10:15", of leeg. */
  time_label: string
  /** Toelichting van de website, of leeg. */
  hint: string
}

export interface NotificationSettings {
  kpi: boolean
  last_kpi_mail: MailStatus | null
}

export interface SecuritySettings {
  login_email: boolean
  two_factor: boolean
  /** Alleen een website-instelling; de app toont hem niet (open vraag 5). */
  session_timeout: string
  session_timeout_options: SettingsOption[]
  last_two_factor_mail: MailStatus | null
  last_login_mail: MailStatus | null
}

export interface ExportSettings {
  default_period: string
  default_format: string
  include_financials: boolean
  include_contracts: boolean
  include_advices: boolean
  period_options: SettingsOption[]
  format_options: SettingsOption[]
}

export interface SettingsOverview {
  notifications: NotificationSettings | null
  security: SecuritySettings | null
  export: ExportSettings | null
  /** Alleen na opslaan. */
  message?: string
}

export interface NotificationInput {
  kpi: boolean
}

export interface SecurityInput {
  login_email: boolean
  two_factor: boolean
}

export interface ExportInput {
  default_period: string
  default_format: string
  include_financials: boolean
  include_contracts: boolean
  include_advices: boolean
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

const mail = (value: MailStatus | null | undefined): MailStatus | null => (value && typeof value === 'object' ? value : null)

function normalize(data: SettingsOverview): SettingsOverview {
  const { notifications, security, export: exportSettings } = data
  return {
    ...data,
    notifications: notifications
      ? { kpi: notifications.kpi, last_kpi_mail: mail(notifications.last_kpi_mail) }
      : null,
    security: security
      ? {
          ...security,
          session_timeout_options: list(security.session_timeout_options),
          last_two_factor_mail: mail(security.last_two_factor_mail),
          last_login_mail: mail(security.last_login_mail),
        }
      : null,
    export: exportSettings
      ? { ...exportSettings, period_options: list(exportSettings.period_options), format_options: list(exportSettings.format_options) }
      : null,
  }
}

const post = async (path: string, body: object, signal?: AbortSignal) =>
  normalize(await apiRequest<SettingsOverview>(path, { method: 'POST', body, signal }))

export const settingsApi = {
  /** GET /settings */
  async get(signal?: AbortSignal): Promise<SettingsOverview> {
    return normalize(await apiRequest<SettingsOverview>('/settings', { signal }))
  },

  /** POST /settings/notifications */
  saveNotifications(input: NotificationInput, signal?: AbortSignal): Promise<SettingsOverview> {
    return post('/settings/notifications', { kpi: input.kpi }, signal)
  },

  /** POST /settings/security, zonder session_timeout. */
  saveSecurity(input: SecurityInput, signal?: AbortSignal): Promise<SettingsOverview> {
    return post('/settings/security', { login_email: input.login_email, two_factor: input.two_factor }, signal)
  },

  /** POST /settings/export */
  saveExport(input: ExportInput, signal?: AbortSignal): Promise<SettingsOverview> {
    return post('/settings/export', input, signal)
  },
}
