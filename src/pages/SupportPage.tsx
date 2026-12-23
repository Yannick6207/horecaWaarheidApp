import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { isApiError } from '../api/http'
import {
  formatSiteDateTime,
  STAFF_STATUSES,
  statusTone,
  SUPPORT_POLL_MS,
  supportApi,
  TICKET_FILTERS,
  type Availability,
  type StaffStatus,
  type SupportCustomer,
  type SupportStats,
  type SupportTicket,
  type TicketFilter,
} from '../api/support'
import { useAuth } from '../auth/authContext'
import { permissionsOf } from '../auth/permissions'
import { FullPageSpinner } from '../components/FullPageSpinner'

type Tab = 'tickets' | 'customers'

const errorText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback)

/**
 * Supportpaneel voor beheerders en medewerkers (HW Support op de website):
 * eigen status, tellers, tickets met filter en (met recht) klanten zoeken.
 */
export function SupportPage() {
  const { user } = useAuth()
  const canSeeCustomers = permissionsOf(user).support_customers
  const [tab, setTab] = useState<Tab>('tickets')

  return (
    <main className="content">
      <div className="page-header">
        <h1>Support</h1>
      </div>
      <AvailabilityCard />
      <StatsCard />
      {canSeeCustomers && (
        <div className="segmented" role="tablist" aria-label="Supportweergaven">
          {(
            [
              ['tickets', 'Tickets'],
              ['customers', 'Klanten'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {tab === 'tickets' || !canSeeCustomers ? <TicketsCard /> : <CustomersCard />}
    </main>
  )
}

function AvailabilityCard() {
  const [data, setData] = useState<Availability | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    supportApi
      .availability(controller.signal)
      .then(setData)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(errorText(err, 'Je status kon niet geladen worden.'))
      })
    return () => controller.abort()
  }, [])

  const change = async (status: StaffStatus) => {
    setSaving(true)
    setError(null)
    try {
      setData(await supportApi.setAvailability(status))
    } catch (err) {
      setError(errorText(err, 'Je status kon niet worden opgeslagen.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card" aria-labelledby="support-status-title">
      <h2 id="support-status-title">Mijn status</h2>
      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor="support-status">Beschikbaarheid</label>
        <select id="support-status" value={data?.current ?? 'afwezig'} disabled={!data || saving} onChange={(e) => void change(e.target.value as StaffStatus)}>
          {STAFF_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      {data && data.staff.length > 0 && (
        <>
          <h3>Team</h3>
          <ul className="list">
            {data.staff.map((member) => (
              <li key={member.user_id} className="list-row">
                <span>{member.name || member.email}</span>
                <span className={`badge ${member.status === 'beschikbaar' ? 'tone-green' : member.status === 'bezet' ? 'tone-orange' : 'tone-neutral'}`}>{member.status_label}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function StatsCard() {
  const [stats, setStats] = useState<SupportStats | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const load = () => {
      if (document.hidden) return
      supportApi
        .stats(controller.signal)
        .then(setStats)
        .catch(() => {
          // Tellers zijn bijzaak: bij een fout blijft de vorige stand staan.
        })
    }
    load()
    const timer = window.setInterval(load, SUPPORT_POLL_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [])

  if (!stats) return null
  const rows: Array<[string, number]> = [
    ['Openstaand', stats.open],
    ['Nieuw', stats.new],
    ['In behandeling', stats.in_progress],
    ['Wachten op klant', stats.waiting_customer],
    ['Urgent', stats.urgent],
    ['Mijn tickets', stats.own_tickets],
  ]

  return (
    <section className="card" aria-labelledby="support-stats-title">
      <h2 id="support-stats-title">Overzicht</h2>
      <dl className="details">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function TicketsCard() {
  const [filter, setFilter] = useState<TicketFilter>('open')
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setTickets(null)
    setError(null)
    const load = (first: boolean) => {
      if (!first && document.hidden) return
      supportApi
        .tickets(filter, controller.signal)
        .then((list) => {
          setTickets(list)
          setError(null)
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted && first) setError(errorText(err, 'De tickets konden niet geladen worden.'))
        })
    }
    load(true)
    const timer = window.setInterval(() => load(false), SUPPORT_POLL_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [filter])

  return (
    <section className="card" aria-labelledby="support-tickets-title">
      <h2 id="support-tickets-title">Tickets</h2>
      <div className="field">
        <label htmlFor="support-filter">Filter</label>
        <select id="support-filter" value={filter} onChange={(e) => setFilter(e.target.value as TicketFilter)}>
          {TICKET_FILTERS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : !tickets ? (
        <FullPageSpinner label="Tickets laden…" />
      ) : tickets.length === 0 ? (
        <p className="muted">Geen tickets voor dit filter.</p>
      ) : (
        <ul className="list">
          {tickets.map((ticket) => (
            <li key={ticket.id}>
              <TicketRow ticket={ticket} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function TicketRow({ ticket }: { ticket: SupportTicket }) {
  return (
    <Link className="contract-row" to={`/support/tickets/${ticket.id}`}>
      <span className="contract-row-main">
        <strong>{ticket.subject || `Ticket #${ticket.id}`}</strong>
        <span className="list-sub">
          {ticket.customer_name || ticket.customer_email}
          {ticket.company_name ? ` · ${ticket.company_name}` : ''} · {formatSiteDateTime(ticket.updated_at)}
        </span>
        {ticket.assigned_to > 0 && <span className="list-sub">Opgepakt door {ticket.assigned_name || ticket.assigned_email || 'medewerker'}</span>}
      </span>
      <span className="contract-row-badges">
        <span className={`badge ${statusTone(ticket.status)}`}>{ticket.status_label}</span>
        {ticket.priority === 'hoog' && <span className="badge tone-red">Urgent</span>}
        {ticket.source === 'registration_verification' && <span className="badge tone-neutral">Bedrijfsverificatie</span>}
      </span>
    </Link>
  )
}


function CustomersCard() {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [customers, setCustomers] = useState<SupportCustomer[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setCustomers(null)
    setError(null)
    supportApi
      .customers(search, controller.signal)
      .then(setCustomers)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(errorText(err, 'De klanten konden niet geladen worden.'))
      })
    return () => controller.abort()
  }, [search])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setSearch(query.trim())
  }

  return (
    <section className="card" aria-labelledby="support-customers-title">
      <h2 id="support-customers-title">Klanten</h2>
      <form className="form" role="search" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="support-customer-query">Zoeken</label>
          <input id="support-customer-query" type="search" value={query} placeholder="Naam, bedrijf of e-mail" onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button className="button button-secondary" type="submit">
          Zoek
        </button>
      </form>
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : !customers ? (
        <FullPageSpinner label="Klanten laden…" />
      ) : customers.length === 0 ? (
        <p className="muted">Geen klanten gevonden.</p>
      ) : (
        <ul className="list">
          {customers.map((customer) => (
            <li key={customer.id}>
              <Link className="contract-row" to={`/support/klanten/${customer.id}`}>
                <span className="contract-row-main">
                  <strong>{customer.name || customer.email}</strong>
                  <span className="list-sub">
                    {customer.email}
                    {customer.company_name ? ` · ${customer.company_name}` : ''}
                  </span>
                </span>
                <span className="contract-row-badges">
                  {customer.plan && <span className="badge tone-neutral">{customer.plan}</span>}
                  {customer.open_tickets > 0 && <span className="badge tone-orange">{customer.open_tickets} open</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
