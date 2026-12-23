import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { isApiError } from '../api/http'
import {
  formatSiteDateTime,
  isAssignedTo,
  isClosedTicket,
  statusTone,
  SUPPORT_POLL_MS,
  supportApi,
  type SupportAuditEntry,
  type SupportMessage,
  type SupportTechnical,
  type SupportTicketDetail,
} from '../api/support'
import { useAuth } from '../auth/authContext'
import { BackLink } from '../components/BackLink'
import { FullPageSpinner } from '../components/FullPageSpinner'

/** Zelfde grens als de website (hw_support_validate_message). */
const MAX_MESSAGE_LENGTH = 2000

const SENDER_LABEL: Record<string, string> = { customer: 'Klant', ai: 'Assistent', staff: 'Medewerker', system: 'Systeem', internal: 'Interne notitie' }

type Phase = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: SupportTicketDetail }

/**
 * Eén ticket, zoals het detail in HW Support: gesprek, klant en acties.
 * Regels van de server: eerst "Beantwoorden" (oppakken), daarna antwoordt
 * alleen de toegewezen medewerker en rondt alleen die af.
 */
export function SupportTicketPage() {
  const { id } = useParams()
  const ticketId = Number(id)
  const { user } = useAuth()
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [reply, setReply] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<null | 'accept' | 'close' | 'reply' | 'note'>(null)
  const [notice, setNotice] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setPhase({ kind: 'loading' })
    supportApi
      .ticket(ticketId, controller.signal)
      .then((data) => setPhase({ kind: 'ready', data }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setPhase({ kind: 'error', message: isApiError(err) ? err.message : 'Het ticket kon niet geladen worden.' })
      })
    return () => controller.abort()
  }, [ticketId, reloadKey])

  // Nieuwe klantberichten ophalen zolang het ticket open is.
  const open = phase.kind === 'ready' && !isClosedTicket(phase.data.ticket)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const tick = () => {
      if (document.hidden) return
      supportApi
        .ticket(ticketId, controller.signal)
        .then((data) => setPhase({ kind: 'ready', data }))
        .catch(() => {
          // Tijdelijke fout: de volgende ronde probeert het opnieuw.
        })
    }
    const timer = window.setInterval(tick, SUPPORT_POLL_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [open, ticketId])

  const messageCount = phase.kind === 'ready' ? phase.data.messages.length : 0
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messageCount])

  const run = useCallback(async (kind: 'accept' | 'close' | 'reply' | 'note', action: () => Promise<SupportTicketDetail>, success?: string) => {
    setBusy(kind)
    setNotice(null)
    try {
      const data = await action()
      setPhase({ kind: 'ready', data })
      if (kind === 'reply') setReply('')
      if (kind === 'note') setNote('')
      if (success) setNotice({ tone: 'success', text: success })
    } catch (err) {
      setNotice({ tone: 'error', text: isApiError(err) ? err.message : 'Dat is niet gelukt. Probeer het opnieuw.' })
    } finally {
      setBusy(null)
    }
  }, [])

  if (phase.kind === 'loading') {
    return (
      <main className="content">
        <FullPageSpinner label="Ticket laden…" />
      </main>
    )
  }

  if (phase.kind === 'error') {
    return (
      <main className="content">
        <BackLink to="/support">Support</BackLink>
        <section className="card">
          <p className="alert alert-error" role="alert">
            {phase.message}
          </p>
          <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const { ticket, messages, customer, technical, audit } = phase.data
  const closed = isClosedTicket(ticket)
  const mine = isAssignedTo(ticket, user?.id)
  const takenByOther = ticket.assigned_to > 0 && !mine
  const verification = ticket.source === 'registration_verification'

  const handleReply = (e: FormEvent) => {
    e.preventDefault()
    const text = reply.trim()
    if (text) void run('reply', () => supportApi.reply(ticket.id, text))
  }
  const handleNote = (e: FormEvent) => {
    e.preventDefault()
    const text = note.trim()
    if (text) void run('note', () => supportApi.note(ticket.id, text), 'Interne notitie opgeslagen.')
  }

  return (
    <main className="content">
      <BackLink to="/support">Support</BackLink>
      <div className="page-header">
        <h1>{ticket.subject || `Ticket #${ticket.id}`}</h1>
      </div>

      <section className="card" aria-labelledby="ticket-info-title">
        <h2 id="ticket-info-title">Ticket</h2>
        <p className="contract-row-badges">
          <span className={`badge ${statusTone(ticket.status)}`}>{ticket.status_label}</span>
          {ticket.priority === 'hoog' && <span className="badge tone-red">Urgent</span>}
          {verification && <span className="badge tone-neutral">Bedrijfsverificatie</span>}
        </p>
        <dl className="details">
          <div>
            <dt>Aangemaakt</dt>
            <dd>{formatSiteDateTime(ticket.created_at) || '-'}</dd>
          </div>
          <div>
            <dt>Opgepakt door</dt>
            <dd>{ticket.assigned_to ? (mine ? 'Jij' : ticket.assigned_name || ticket.assigned_email) : 'Nog niemand'}</dd>
          </div>
        </dl>
        {verification && (
          <p className="alert alert-info">Bedrijfsverificaties rond je af op de website: daar kun je het bewijs openen en goedkeuren of afwijzen.</p>
        )}
        {takenByOther && !closed && <p className="alert alert-info">Dit ticket is aan een andere medewerker toegewezen.</p>}
        {!closed && (
          <div className="button-row">
            {!ticket.assigned_to && (
              <button className="button button-primary" type="button" disabled={busy !== null} onClick={() => void run('accept', () => supportApi.accept(ticket.id))}>
                {busy === 'accept' ? 'Bezig…' : 'Beantwoorden'}
              </button>
            )}
            {(mine || !ticket.assigned_to) && !verification && (
              <button className="button button-secondary" type="button" disabled={busy !== null} onClick={() => void run('close', () => supportApi.close(ticket.id), 'Het ticket is afgerond.')}>
                {busy === 'close' ? 'Bezig…' : 'Afronden'}
              </button>
            )}
          </div>
        )}
      </section>

      {notice && (
        <p className={`alert ${notice.tone === 'error' ? 'alert-error' : 'alert-success'}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <section className="card" aria-labelledby="ticket-chat-title">
        <h2 id="ticket-chat-title">Gesprek</h2>
        <div className="chat-messages" aria-live="polite">
          {messages.length === 0 ? <p className="muted">Nog geen berichten.</p> : messages.map((m) => <SupportBubble key={m.id} message={m} />)}
          <div ref={endRef} />
        </div>
        {mine && !closed && (
          <form className="chat-composer" onSubmit={handleReply}>
            <label className="visually-hidden" htmlFor="support-reply">
              Antwoord aan de klant
            </label>
            <textarea
              id="support-reply"
              rows={2}
              value={reply}
              maxLength={MAX_MESSAGE_LENGTH}
              placeholder="Typ je antwoord aan de klant…"
              onChange={(e) => setReply(e.target.value)}
              disabled={busy !== null}
            />
            <button className="button button-primary" type="submit" disabled={busy !== null || !reply.trim()}>
              Versturen
            </button>
          </form>
        )}
      </section>

      <section className="card" aria-labelledby="ticket-note-title">
        <h2 id="ticket-note-title">Interne notitie</h2>
        <p className="muted small">De klant ziet deze notitie niet.</p>
        <form className="form" onSubmit={handleNote}>
          <div className="field">
            <label htmlFor="support-note">Notitie</label>
            <textarea id="support-note" rows={3} value={note} maxLength={MAX_MESSAGE_LENGTH} onChange={(e) => setNote(e.target.value)} disabled={busy !== null} />
          </div>
          <button className="button button-secondary" type="submit" disabled={busy !== null || !note.trim()}>
            {busy === 'note' ? 'Opslaan…' : 'Notitie opslaan'}
          </button>
        </form>
      </section>

      {customer && (
        <section className="card" aria-labelledby="ticket-customer-title">
          <h2 id="ticket-customer-title">Klant</h2>
          <dl className="details">
            <div>
              <dt>Naam</dt>
              <dd>{customer.name || '-'}</dd>
            </div>
            <div>
              <dt>E-mail</dt>
              <dd>{customer.email || '-'}</dd>
            </div>
            <div>
              <dt>Bedrijf</dt>
              <dd>{customer.company_name || '-'}</dd>
            </div>
            <div>
              <dt>Abonnement</dt>
              <dd>{customer.plan || '-'}</dd>
            </div>
          </dl>
          <Link className="button button-link" to={`/support/klanten/${customer.id}`}>
            Klantprofiel bekijken
          </Link>
        </section>
      )}

      <TechnicalCard technical={technical} />
      <AuditCard audit={audit} />
    </main>
  )
}

function SupportBubble({ message }: { message: SupportMessage }) {
  const type = message.sender_type
  const className =
    type === 'staff'
      ? 'chat-bubble chat-bubble-customer'
      : type === 'internal'
        ? 'chat-bubble chat-bubble-internal'
        : type === 'system'
          ? 'chat-bubble chat-bubble-system'
          : 'chat-bubble'
  return (
    <div className={className}>
      <span className="chat-bubble-meta">
        {SENDER_LABEL[type] ?? type} · {formatSiteDateTime(message.created_at)}
      </span>
      <p>{message.message}</p>
    </div>
  )
}

/** Activiteitenhistorie, zoals op de website. */
export function AuditCard({ audit }: { audit: SupportAuditEntry[] }) {
  return (
    <section className="card" aria-labelledby="support-audit-title">
      <h2 id="support-audit-title">Activiteitenhistorie</h2>
      {audit.length === 0 ? (
        <p className="muted">Nog geen supportacties vastgelegd.</p>
      ) : (
        <ul className="list">
          {audit.map((entry) => (
            <li key={entry.id}>
              <strong>{entry.label || entry.action}</strong>
              <span className="list-sub">
                {formatSiteDateTime(entry.created_at)}
                {entry.actor_name ? ` · ${entry.actor_name}` : ''}
              </span>
              {entry.details && <p className="small">{entry.details}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Laatste contractanalyse van de klant; de server stuurt dit alleen naar beheerders. */
export function TechnicalCard({ technical }: { technical: SupportTechnical | [] }) {
  if (Array.isArray(technical)) return null
  return (
    <section className="card" aria-labelledby="ticket-technical-title">
      <h2 id="ticket-technical-title">Technische status</h2>
      {!technical.has_status ? (
        <p className="muted">{technical.message || 'Geen gegevens.'}</p>
      ) : (
        <dl className="details">
          <div>
            <dt>Laatste analyse</dt>
            <dd>{technical.analysis_status || '-'}</dd>
          </div>
          <div>
            <dt>Tijdstip</dt>
            <dd>{formatSiteDateTime(technical.analysis_time ?? '') || '-'}</dd>
          </div>
          <div>
            <dt>Bestandstype</dt>
            <dd>{technical.file_type || '-'}</dd>
          </div>
          {technical.error_code && (
            <div>
              <dt>Foutcode</dt>
              <dd>
                {technical.error_code}
                {technical.failed_step ? ` (${technical.failed_step})` : ''}
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  )
}
