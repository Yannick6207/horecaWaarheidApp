/**
 * Supportpaneel voor beheerders en medewerkers. Endpoints (plugin:
 * includes/support/rest-routes.php, met Bearer-token sinds bafe6f8):
 * - GET  /support/tickets?status=     lijst (open, nieuw, open_status, in_behandeling,
 *                                     wacht_op_klant, opgelost, gesloten, all)
 * - GET  /support/tickets/{id}        ticket, berichten, klant, technisch, log
 * - POST /support/tickets/{id}        action=accept | close (alleen de toegewezen medewerker)
 * - POST /support/tickets/{id}/messages  message (alleen na oppakken, door de toegewezen medewerker)
 * - POST /support/tickets/{id}/notes     note (intern, ziet de klant niet)
 * - GET  /support/customers?search=   klanten (alleen met permissions.support_customers)
 * - GET  /support/customers/{id}      klantprofiel en tickets
 * - GET|POST /support/availability    eigen status (beschikbaar, bezet, afwezig) + team
 * - GET  /support/stats               tellers
 *
 * Een klant krijgt overal 403 hw_support_forbidden. Bedrijfsverificaties
 * (source registration_verification) rondt de app niet af: het bewijs is alleen
 * op de website te openen.
 */
import { apiRequest } from './client'

export type TicketStatus = 'nieuw' | 'open' | 'in_behandeling' | 'wacht_op_klant' | 'opgelost' | 'gesloten'
export type TicketFilter = 'open' | 'nieuw' | 'open_status' | 'in_behandeling' | 'wacht_op_klant' | 'opgelost' | 'gesloten' | 'all'
export type StaffStatus = 'beschikbaar' | 'bezet' | 'afwezig'

/** Filters in dezelfde volgorde en met dezelfde teksten als de website. */
export const TICKET_FILTERS: Array<{ key: TicketFilter; label: string }> = [
  { key: 'open', label: 'Openstaand' },
  { key: 'nieuw', label: 'Nieuw' },
  { key: 'open_status', label: 'Open' },
  { key: 'in_behandeling', label: 'In behandeling' },
  { key: 'wacht_op_klant', label: 'Wachten op klant' },
  { key: 'opgelost', label: 'Opgelost' },
  { key: 'gesloten', label: 'Gesloten' },
  { key: 'all', label: 'Alles' },
]

export const STAFF_STATUSES: Array<{ key: StaffStatus; label: string }> = [
  { key: 'beschikbaar', label: 'Beschikbaar' },
  { key: 'bezet', label: 'Bezet' },
  { key: 'afwezig', label: 'Afwezig' },
]

/** hw_support_prepare_ticket() */
export interface SupportTicket {
  id: number
  user_id: number
  assigned_to: number
  assigned_name: string
  assigned_email: string
  customer_name: string
  customer_email: string
  company_name: string
  subject: string
  status: TicketStatus
  status_label: string
  /** laag, middel, hoog */
  priority: string
  /** ai_chat of registration_verification */
  source: string
  last_message: string
  last_customer_message_at: string
  created_at: string
  updated_at: string
}

/** hw_support_prepare_message_row(): customer, ai, staff, system of internal */
export interface SupportMessage {
  id: number
  ticket_id: number
  user_id: number
  sender_type: string
  message: string
  created_at: string
}

export interface SupportUsageItem {
  key: string
  label: string
  used: number
  limit: number
  remaining: number
}

/** hw_support_prepare_customer_profile(): zonder contractinhoud of betaalgegevens. */
export interface SupportCustomer {
  id: number
  name: string
  email: string
  company_name: string
  plan: string
  account_status: string
  registered_at: string
  last_login_at: string
  usage: SupportUsageItem[]
  open_tickets: number
  kvk_nummer?: string
  plaats?: string
  /** Alleen voor beheerders (hw_view_support_billing); anders leeg. */
  subscription?: { plan: string; status: string; source_label: string } | []
}

/** Laatste contractanalyse; alleen voor beheerders, anders een lege lijst. */
export interface SupportTechnical {
  has_status?: boolean
  message?: string
  analysis_status?: string
  analysis_time?: string
  file_type?: string
  error_code?: string
  failed_step?: string
}

/** hw_support_get_audit_log() */
export interface SupportAuditEntry {
  id: number
  ticket_id: number
  actor_name: string
  action: string
  label: string
  details: string
  created_at: string
}

export interface SupportTicketDetail {
  ticket: SupportTicket
  messages: SupportMessage[]
  customer: SupportCustomer | null
  technical: SupportTechnical | []
  audit: SupportAuditEntry[]
}

export interface SupportCustomerDetail {
  customer: SupportCustomer
  tickets: SupportTicket[]
  technical: SupportTechnical | []
  audit: SupportAuditEntry[]
}

export interface StaffMember {
  user_id: number
  name: string
  email: string
  status: StaffStatus
  status_label: string
  updated_at: string
}

export interface Availability {
  current: StaffStatus
  staff: StaffMember[]
}

export interface SupportStats {
  open: number
  new: number
  open_status: number
  in_progress: number
  waiting_customer: number
  urgent: number
  own_tickets: number
  resolved: number
}

export const supportApi = {
  tickets: (status: TicketFilter, signal?: AbortSignal) =>
    apiRequest<{ tickets: SupportTicket[] }>('/support/tickets', { query: { status }, signal }).then((r) => r.tickets),
  ticket: (id: number, signal?: AbortSignal) => apiRequest<SupportTicketDetail>(`/support/tickets/${id}`, { signal }),
  accept: (id: number) => apiRequest<SupportTicketDetail>(`/support/tickets/${id}`, { method: 'POST', body: { action: 'accept' } }),
  close: (id: number) => apiRequest<SupportTicketDetail>(`/support/tickets/${id}`, { method: 'POST', body: { action: 'close' } }),
  reply: (id: number, message: string) =>
    apiRequest<SupportTicketDetail>(`/support/tickets/${id}/messages`, { method: 'POST', body: { message } }),
  note: (id: number, note: string) => apiRequest<SupportTicketDetail>(`/support/tickets/${id}/notes`, { method: 'POST', body: { note } }),
  customers: (search: string, signal?: AbortSignal) =>
    apiRequest<{ customers: SupportCustomer[] }>('/support/customers', { query: { search: search || undefined }, signal }).then((r) => r.customers),
  customer: (id: number, signal?: AbortSignal) => apiRequest<SupportCustomerDetail>(`/support/customers/${id}`, { signal }),
  availability: (signal?: AbortSignal) => apiRequest<Availability>('/support/availability', { signal }),
  setAvailability: (status: StaffStatus) => apiRequest<Availability>('/support/availability', { method: 'POST', body: { status } }),
  stats: (signal?: AbortSignal) => apiRequest<{ stats: SupportStats }>('/support/stats', { signal }).then((r) => r.stats),
}

/** Een ticket is "van mij" als het aan mij is toegewezen. */
export function isAssignedTo(ticket: SupportTicket, userId: number | undefined): boolean {
  return !!userId && ticket.assigned_to === userId
}

export function isClosedTicket(ticket: SupportTicket): boolean {
  return ticket.status === 'opgelost' || ticket.status === 'gesloten'
}

/** "2026-12-23 14:05:00" (sitetijd) → "23-12-2026 14:05". Leeg blijft leeg. */
export function formatSiteDateTime(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value || '')
  return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}:${m[5]}` : value || ''
}

/** Zelfde ritme als de chat; de website pollt het supportpaneel ook. */
export const SUPPORT_POLL_MS = 15_000

export function statusTone(status: SupportTicket['status']): string {
  if (status === 'nieuw' || status === 'open') return 'tone-red'
  if (status === 'in_behandeling' || status === 'wacht_op_klant') return 'tone-orange'
  return 'tone-green'
}
