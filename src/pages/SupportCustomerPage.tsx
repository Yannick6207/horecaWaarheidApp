import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { isApiError } from '../api/http'
import { formatSiteDateTime, supportApi, type SupportCustomerDetail } from '../api/support'
import { BackLink } from '../components/BackLink'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { TicketRow } from './SupportPage'
import { AuditCard, TechnicalCard } from './SupportTicketPage'

type Phase = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: SupportCustomerDetail }

/** Klantprofiel voor support: zonder contractinhoud of financiële details, net als op de website. */
export function SupportCustomerPage() {
  const { id } = useParams()
  const customerId = Number(id)
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setPhase({ kind: 'loading' })
    supportApi
      .customer(customerId, controller.signal)
      .then((data) => setPhase({ kind: 'ready', data }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setPhase({ kind: 'error', message: isApiError(err) ? err.message : 'De klant kon niet geladen worden.' })
      })
    return () => controller.abort()
  }, [customerId])

  if (phase.kind === 'loading') {
    return (
      <main className="content">
        <FullPageSpinner label="Klant laden…" />
      </main>
    )
  }

  if (phase.kind === 'error') {
    return (
      <main className="content">
        <BackLink to="/support">Support</BackLink>
        <p className="alert alert-error" role="alert">
          {phase.message}
        </p>
      </main>
    )
  }

  const { customer, tickets, technical, audit } = phase.data
  const subscription = Array.isArray(customer.subscription) ? null : customer.subscription
  const rows: Array<[string, string]> = [
    ['E-mail', customer.email],
    ['Bedrijf', customer.company_name],
    ['KvK-nummer', customer.kvk_nummer ?? ''],
    ['Plaats', customer.plaats ?? ''],
    ['Abonnement', customer.plan],
    ['Geregistreerd', formatSiteDateTime(customer.registered_at)],
    ['Laatst ingelogd', formatSiteDateTime(customer.last_login_at)],
  ]
  if (subscription) rows.push(['Toegang', subscription.source_label])

  return (
    <main className="content">
      <BackLink to="/support">Support</BackLink>
      <div className="page-header">
        <h1>{customer.name || customer.email}</h1>
      </div>

      <section className="card" aria-labelledby="customer-title">
        <h2 id="customer-title">Gegevens</h2>
        <dl className="details">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || '-'}</dd>
            </div>
          ))}
        </dl>
      </section>

      {customer.usage.length > 0 && (
        <section className="card" aria-labelledby="customer-usage-title">
          <h2 id="customer-usage-title">Gebruik</h2>
          <ul className="list">
            {customer.usage.map((item) => (
              <li key={item.key} className="list-row">
                <span>{item.label}</span>
                <span className="list-value">
                  {item.used} van {item.limit}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" aria-labelledby="customer-tickets-title">
        <h2 id="customer-tickets-title">Tickets</h2>
        {tickets.length === 0 ? (
          <p className="muted">Deze klant heeft geen tickets.</p>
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

      <TechnicalCard technical={technical} />
      <AuditCard audit={audit} />
    </main>
  )
}
