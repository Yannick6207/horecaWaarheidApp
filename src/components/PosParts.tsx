import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { PosConnection, PosField } from '../api/pos'
import { connectionTone, credentialError, syncShortLabel, syncTone } from '../lib/pos'
import { FieldError } from './FieldError'

export function SyncStatus({ status, label }: { status: string | null; label: string | null }) {
  return (
    <span className="pos-sync">
      <span className={`badge ${syncTone(status)}`}>{syncShortLabel(status)}</span> {label && <small>{label}</small>}
    </span>
  )
}

export function ConnectionBadge({ connection }: { connection: PosConnection }) {
  return <span className={`badge ${connectionTone(connection.status)}`}>{connection.status_label || connection.status}</span>
}

/**
 * De velden die de kassa vraagt (GET /pos/providers). Geheime velden zijn
 * wachtwoordvelden; bij wijzigen houdt een leeg geheim veld de opgeslagen waarde.
 */
export function CredentialFields({
  fields,
  values,
  errors,
  editing,
  onChange,
}: {
  fields: PosField[]
  values: Record<string, string>
  errors: Record<string, string>
  /** true bij een bestaande koppeling: leeg geheim veld = huidige waarde houden. */
  editing: boolean
  onChange: (key: string, value: string) => void
}) {
  return (
    <>
      {fields.map((field) => {
        const error = credentialError(errors, field.key)
        const id = `pos-credential-${field.key}`
        return (
          <label key={field.key} className="field" htmlFor={id}>
            <span>
              {field.label}
              {field.required ? '' : ' (optioneel)'}
            </span>
            {field.type === 'select' ? (
              <select id={id} name={field.key} value={values[field.key] ?? ''} aria-invalid={!!error} onChange={(e) => onChange(field.key, e.target.value)}>
                {!field.required && <option value="">Geen keuze</option>}
                {field.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                name={field.key}
                type={field.type === 'secret' ? 'password' : 'text'}
                autoComplete={field.type === 'secret' ? 'new-password' : 'off'}
                autoCapitalize="off"
                spellCheck={false}
                value={values[field.key] ?? ''}
                aria-invalid={!!error}
                onChange={(e) => onChange(field.key, e.target.value)}
              />
            )}
            {editing && field.type === 'secret' && <small className="field-hint">Laat leeg om de opgeslagen waarde te houden.</small>}
            <FieldError message={error} />
          </label>
        )
      })}
    </>
  )
}

/** Bevestigen voordat een koppeling met haar kassa-omzet wordt verwijderd. */
export function ConfirmDeletePosDialog({ name, busy, onConfirm, onCancel }: { name: string; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const keepButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    keepButton.current?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onCancel()
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="pos-delete-title" aria-describedby="pos-delete-text">
        <h2 id="pos-delete-title">Kassakoppeling “{name}” verwijderen?</h2>
        <p id="pos-delete-text">
          De opgehaalde kassa-omzet van deze koppeling wordt verwijderd. Dagregistraties die al in je invoer staan, blijven staan.
        </p>
        <div className="stack">
          <button ref={keepButton} className="button button-secondary" type="button" onClick={onCancel}>
            Koppeling behouden
          </button>
          <button className="button button-danger" type="button" onClick={onConfirm} disabled={busy}>
            {busy ? 'Verwijderen…' : 'Koppeling verwijderen'}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Wachten tot de gebruiker bij de kassa is ingelogd (usePosOauth). De
 * inlogpagina opent buiten de app; daarna komt de gebruiker zelf terug.
 */
export function PosOauthWaiting({ providerLabel, opened, onReopen, onCancel }: { providerLabel: string; opened: boolean; onReopen: () => void; onCancel: () => void }) {
  return (
    <div className="stack" role="status" aria-live="polite">
      <p>
        <span className="spinner spinner-inline" aria-hidden="true" /> <strong>Wachten tot je bent ingelogd bij {providerLabel}…</strong>
      </p>
      <p className="muted small">
        {opened
          ? 'Log in en geef toestemming in het venster dat net is geopend. Ga daarna terug naar de app: de koppeling verschijnt hier vanzelf.'
          : 'De inlogpagina ging niet vanzelf open. Open hem met de knop hieronder; ga na het inloggen terug naar de app.'}
      </p>
      <div className="button-row">
        <button className={`button ${opened ? 'button-secondary' : 'button-primary'}`} type="button" onClick={onReopen}>
          {opened ? 'Inlogpagina opnieuw openen' : 'Inlogpagina openen'}
        </button>
        <button className="button button-link" type="button" onClick={onCancel}>
          Annuleren
        </button>
      </div>
    </div>
  )
}
