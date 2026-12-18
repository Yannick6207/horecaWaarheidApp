import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import {
  PASSWORD_RULES,
  normalizeKvk,
  register,
  validateRegistration,
  type RegisterFieldErrors as FieldErrors,
  type RegisterFormValues as Fields,
} from '../api/account'
import { isApiError } from '../api/http'
import { AuthLayout } from '../components/AuthLayout'
import { FieldError } from '../components/FieldError'
import { sitePage } from '../config'
import { formatWait } from '../lib/format'
import { openExternal } from '../native/openExternal'

const EMPTY: Fields = {
  kvk_nummer: '',
  contactpersoon: '',
  email: '',
  telefoon: '',
  plaats: '',
  password: '',
  password_confirm: '',
}

export function RegisterPage() {
  const [values, setValues] = useState<Fields>(EMPTY)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  function update<K extends keyof Fields>(key: K, value: string) {
    setValues((v) => ({ ...v, [key]: value }))
    if (fieldErrors[key]) setFieldErrors((e) => ({ ...e, [key]: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError(null)

    const errors = validateRegistration(values, acceptedTerms)
    setFieldErrors(errors)
    if (Object.keys(errors).length) {
      setError('Controleer de gemarkeerde velden.')
      return
    }

    setSubmitting(true)
    try {
      const result = await register({
        kvk_nummer: normalizeKvk(values.kvk_nummer),
        contactpersoon: values.contactpersoon.trim(),
        email: values.email.trim(),
        telefoon: values.telefoon.trim(),
        plaats: values.plaats.trim(),
        password: values.password,
        accepted_terms: true,
      })
      setValues(EMPTY)
      setDone(result.message)
    } catch (err) {
      setValues((v) => ({ ...v, password: '', password_confirm: '' }))
      if (isApiError(err) && err.fields) {
        setFieldErrors(err.fields as FieldErrors)
        setError(err.message)
      } else if (isApiError(err) && err.status === 404) {
        // Endpoint nog niet aanwezig op deze server.
        setUnavailable(true)
      } else if (isApiError(err) && err.status === 429 && err.retryAfter) {
        setError(`Te veel registratiepogingen. Probeer het opnieuw over ${formatWait(err.retryAfter)}.`)
      } else if (isApiError(err)) {
        setError(err.message)
      } else {
        setError('Er ging iets mis. Probeer het later opnieuw.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (done) {
    return (
      <AuthLayout title="Controleer je e-mail">
        <p className="alert alert-info" role="status">
          {done || 'Open de link in de verificatiemail om je registratie af te ronden.'}
        </p>
        <p className="muted">Pas na de verificatie kun je inloggen.</p>
        <Link className="button button-primary button-block" to="/login" replace>
          Naar inloggen
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Account aanmaken" subtitle="Krijg meer inzicht in jouw horecaonderneming.">
      {unavailable && (
        <div className="alert alert-warning" role="alert">
          <p>Registreren via de app is op deze server nog niet beschikbaar.</p>
          <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('registreren'))}>
            Registreer via de website
          </button>
        </div>
      )}

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      <form className="form" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span>KVK-nummer</span>
          <input
            name="kvk_nummer"
            inputMode="numeric"
            autoComplete="off"
            maxLength={12}
            value={values.kvk_nummer}
            aria-invalid={!!fieldErrors.kvk_nummer}
            onChange={(e) => update('kvk_nummer', e.target.value)}
          />
          <small className="field-hint">De bedrijfsnaam halen we op bij de KVK.</small>
          <FieldError message={fieldErrors.kvk_nummer} />
        </label>

        <label className="field">
          <span>Contactpersoon</span>
          <input
            name="contactpersoon"
            autoComplete="name"
            value={values.contactpersoon}
            aria-invalid={!!fieldErrors.contactpersoon}
            onChange={(e) => update('contactpersoon', e.target.value)}
          />
          <FieldError message={fieldErrors.contactpersoon} />
        </label>

        <label className="field">
          <span>E-mailadres</span>
          <input
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={values.email}
            aria-invalid={!!fieldErrors.email}
            onChange={(e) => update('email', e.target.value)}
          />
          <FieldError message={fieldErrors.email} />
        </label>

        <label className="field">
          <span>
            Telefoonnummer <span className="muted">(optioneel)</span>
          </span>
          <input
            type="tel"
            name="telefoon"
            autoComplete="tel"
            value={values.telefoon}
            aria-invalid={!!fieldErrors.telefoon}
            onChange={(e) => update('telefoon', e.target.value)}
          />
          <FieldError message={fieldErrors.telefoon} />
        </label>

        <label className="field">
          <span>
            Plaats <span className="muted">(optioneel)</span>
          </span>
          <input
            name="plaats"
            autoComplete="address-level2"
            value={values.plaats}
            aria-invalid={!!fieldErrors.plaats}
            onChange={(e) => update('plaats', e.target.value)}
          />
          <FieldError message={fieldErrors.plaats} />
        </label>

        <label className="field">
          <span>Wachtwoord</span>
          <input
            type="password"
            name="password"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            value={values.password}
            aria-invalid={!!fieldErrors.password}
            aria-describedby="password-rules"
            onChange={(e) => update('password', e.target.value)}
          />
          <ul className="password-rules" id="password-rules">
            {PASSWORD_RULES.map((rule) => {
              const ok = rule.test(values.password)
              return (
                <li key={rule.key} className={ok ? 'ok' : undefined}>
                  <span aria-hidden="true">{ok ? '✓' : '•'}</span> {rule.label}
                  <span className="visually-hidden">{ok ? ' (voldaan)' : ' (nog niet voldaan)'}</span>
                </li>
              )
            })}
          </ul>
          <FieldError message={fieldErrors.password} />
        </label>

        <label className="field">
          <span>Wachtwoord bevestigen</span>
          <input
            type="password"
            name="password_confirm"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            value={values.password_confirm}
            aria-invalid={!!fieldErrors.password_confirm}
            onChange={(e) => update('password_confirm', e.target.value)}
          />
          <FieldError message={fieldErrors.password_confirm} />
        </label>

        <div className="checkbox-field">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={acceptedTerms}
              aria-invalid={!!fieldErrors.accepted_terms}
              onChange={(e) => {
                setAcceptedTerms(e.target.checked)
                setFieldErrors((f) => ({ ...f, accepted_terms: undefined }))
              }}
            />
            <span>
              Ik ga akkoord met de Algemene Voorwaarden en de Privacyverklaring, en ik bevestig dat ik namens dit
              bedrijf een account mag aanmaken.
            </span>
          </label>
          <p className="inline-links">
            <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('algemene-voorwaarden'))}>
              Algemene Voorwaarden
            </button>
            <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('privacybeleid'))}>
              Privacyverklaring
            </button>
          </p>
          <FieldError message={fieldErrors.accepted_terms} />
        </div>

        <button className="button button-primary" type="submit" disabled={submitting}>
          {submitting ? 'Account aanmaken…' : 'Account aanmaken'}
        </button>
      </form>

      <p className="auth-switch">
        Heb je al een account? <Link to="/login">Inloggen</Link>
      </p>
    </AuthLayout>
  )
}
