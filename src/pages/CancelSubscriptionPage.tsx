import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { isApiError } from '../api/http'
import { subscriptionApi, type CancelConfirmation, type CancelPreview } from '../api/subscription'
import { FieldError } from '../components/FieldError'
import { FullPageSpinner } from '../components/FullPageSpinner'
import type { SubscriptionLocationState } from './SubscriptionPage'
import { BackLink } from '../components/BackLink'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; preview: CancelPreview }

/** Zoals het verplichte veld op de website (hw_cancel_user_subscription geeft dezelfde tekst). */
const REASON_REQUIRED = 'Selecteer een reden voor je opzegging.'

/**
 * Abonnement opzeggen, zoals op de website: reden, toelichting en een
 * bevestigingsvraag met de teksten van de server. Kan opzeggen niet (al
 * opgezegd of geen betaald abonnement), dan de melding van de server.
 */
export function CancelSubscriptionPage() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [reasonError, setReasonError] = useState('')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    subscriptionApi
      .cancelPreview(controller.signal)
      .then((preview) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', preview })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De opzeggegevens konden niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => () => request.current?.abort(), [])

  const retry = () => setReloadKey((k) => k + 1)

  const header = (
    <>
      <BackLink to="/abonnement">
        Mijn abonnement
      </BackLink>
      <div className="page-header">
        <h1>Abonnement opzeggen</h1>
      </div>
    </>
  )

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Laden…" />
      </main>
    )
  }

  if (load.kind === 'error') {
    return (
      <main className="content">
        {header}
        <section className="card">
          <p className="alert alert-error" role="alert">
            {load.message}
          </p>
          <button className="button button-primary" type="button" onClick={retry}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const { preview } = load

  if (!preview.cancellable) {
    return (
      <main className="content">
        {header}
        <section className="card">
          {/* Al opgezegd (open vraag 15b): de melding met de einddatum, zonder formulier. */}
          <p className={preview.already_cancelled ? 'alert alert-success' : 'alert alert-warning'}>
            {preview.message || 'Er is geen actief betaald abonnement om op te zeggen.'}
          </p>
          <div className="button-row">
            <Link className="button button-secondary" to="/abonnement">
              Naar Mijn abonnement
            </Link>
            {!preview.already_cancelled && (
              <button className="button button-secondary" type="button" onClick={retry}>
                Opnieuw proberen
              </button>
            )}
          </div>
        </section>
      </main>
    )
  }

  const openConfirm = (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!reason) {
      setReasonError(REASON_REQUIRED)
      return
    }
    setReasonError('')
    setConfirming(true)
  }

  const cancel = () => {
    setConfirming(false)
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')

    subscriptionApi
      .cancel({ reason, note }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        const state: SubscriptionLocationState = { notice: result.message }
        navigate('/abonnement', { replace: true, state })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        if (isApiError(err) && err.code === 'hw_cancel_reason_required') {
          setReasonError(err.fields?.reason || err.message)
          return
        }
        if (isApiError(err) && err.code === 'hw_subscription_not_cancellable') {
          // Intussen opgezegd (bijv. op de website): toon de melding van de server.
          setLoad({ kind: 'ready', preview: { cancellable: false, already_cancelled: false, message: err.message, reasons: preview.reasons } })
          // En haal de opzeggegevens opnieuw op, zodat "al opgezegd" als zodanig getoond wordt.
          retry()
          return
        }
        setError(isApiError(err) ? err.message : 'De opzegging kon niet worden verwerkt. Probeer het opnieuw.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })
  }

  return (
    <main className="content">
      {header}
      <section className="card">
        <dl className="details">
          <div>
            <dt>Huidig abonnement</dt>
            <dd>{preview.name}</dd>
          </div>
          <div>
            <dt>Prijs</dt>
            <dd>{preview.amount_label}</dd>
          </div>
          <div>
            <dt>Startdatum</dt>
            <dd>{preview.started_label || '-'}</dd>
          </div>
          <div>
            <dt>Actief tot</dt>
            <dd>{preview.effective_at_label || '-'}</dd>
          </div>
        </dl>

        <form className="form" onSubmit={openConfirm} noValidate>
          <label className="field">
            <span>Reden van opzegging *</span>
            <select
              name="reason"
              value={reason}
              aria-invalid={reasonError ? true : undefined}
              onChange={(e) => {
                setReason(e.target.value)
                setReasonError('')
              }}
            >
              <option value="">Selecteer een reden</option>
              {preview.reasons.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldError message={reasonError} />
          </label>
          <label className="field">
            <span>Toelichting</span>
            <textarea name="note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <div className="button-row">
            <Link className="button button-secondary" to="/abonnement">
              Terug
            </Link>
            <button className="button button-danger" type="submit" disabled={busy}>
              {busy ? 'Opzeggen…' : 'Abonnement opzeggen'}
            </button>
          </div>
        </form>
      </section>

      {confirming && <ConfirmCancelDialog confirmation={preview.confirmation} onConfirm={cancel} onCancel={() => setConfirming(false)} />}
    </main>
  )
}

function ConfirmCancelDialog({ confirmation, onConfirm, onCancel }: { confirmation: CancelConfirmation; onConfirm: () => void; onCancel: () => void }) {
  const keepButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    keepButton.current?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onCancel()
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="cancel-title" aria-describedby="cancel-text">
        <h2 id="cancel-title">{confirmation.title || 'Weet je zeker dat je je abonnement wilt opzeggen?'}</h2>
        <div id="cancel-text">
          {confirmation.text && <p>{confirmation.text}</p>}
          {confirmation.payments && <p>{confirmation.payments}</p>}
        </div>
        <div className="stack">
          <button ref={keepButton} className="button button-secondary" type="button" onClick={onCancel}>
            Abonnement behouden
          </button>
          <button className="button button-danger" type="button" onClick={onConfirm}>
            Abonnement opzeggen
          </button>
        </div>
      </div>
    </div>
  )
}
