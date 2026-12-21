import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { deleteAccount } from '../api/account'
import { isApiError } from '../api/http'
import { useAuth } from '../auth/authContext'
import { endLocalSession } from '../auth/session'
import { AuthLayout } from '../components/AuthLayout'
import { FieldError } from '../components/FieldError'
import { sitePage } from '../config'
import { formatWait } from '../lib/format'
import { openExternal } from '../native/openExternal'

type Errors = { password?: string; confirm_email?: string; confirm?: string }

export function DeleteAccountPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [confirmEmail, setConfirmEmail] = useState('')
  const [password, setPassword] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [error, setError] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError(null)

    const next: Errors = {}
    if (!user || confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
      next.confirm_email = 'Typ precies het e-mailadres van je account.'
    }
    if (!password) next.password = 'Vul je wachtwoord in.'
    if (!understood) next.confirm = 'Bevestig dat je begrijpt wat er gebeurt.'
    setErrors(next)
    if (Object.keys(next).length) return

    setSubmitting(true)
    try {
      await deleteAccount({ password, confirmEmail: confirmEmail.trim() })
      // Eerst naar de (onbeveiligde) bevestiging, dan de lokale tokens wissen.
      navigate('/account-verwijderd', { replace: true })
      await endLocalSession()
    } catch (err) {
      setPassword('')
      if (isApiError(err) && err.status === 403) {
        setErrors({ password: 'Het wachtwoord is onjuist.' })
      } else if (isApiError(err) && err.status === 400 && err.code === 'hw_account_delete_confirm_mismatch') {
        setErrors({ confirm_email: err.message })
      } else if (isApiError(err) && err.status === 404) {
        setUnavailable(true)
      } else if (isApiError(err) && err.status === 429 && err.retryAfter) {
        setError(`Te veel pogingen. Probeer het opnieuw over ${formatWait(err.retryAfter)}.`)
      } else if (isApiError(err)) {
        setError(err.message)
      } else {
        setError('Er ging iets mis. Je account is niet verwijderd.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout title="Account verwijderen">
      <p>
        Als je je account verwijdert, verwijderen wij je persoonsgegevens, dashboardinvoer, contractuploads,
        AI-analyses en supportkoppelingen waar dat mogelijk is. Facturen en noodzakelijke betaaladministratie bewaren
        wij zolang dat wettelijk verplicht is.
      </p>
      <p className="alert alert-warning">
        Dit kan niet ongedaan worden gemaakt. Download eerst gegevens of facturen die je wilt bewaren via de website.
      </p>

      {unavailable && (
        <div className="alert alert-warning" role="alert">
          <p>Verwijderen via de app is op deze server nog niet beschikbaar.</p>
          <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('account-verwijderen'))}>
            Verwijder je account via de website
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
          <span>Typ je e-mailadres ter bevestiging</span>
          <input
            type="email"
            name="confirm_email"
            autoComplete="off"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={user?.email}
            value={confirmEmail}
            aria-invalid={!!errors.confirm_email}
            onChange={(e) => setConfirmEmail(e.target.value)}
          />
          <FieldError message={errors.confirm_email} />
        </label>

        <label className="field">
          <span>Wachtwoord</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            aria-invalid={!!errors.password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <FieldError message={errors.password} />
        </label>

        <div className="checkbox-field">
          <label className="checkbox">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>Ik begrijp dat mijn account wordt verwijderd en dat wettelijk verplichte administratie bewaard kan blijven.</span>
          </label>
          <FieldError message={errors.confirm} />
        </div>

        <button className="button button-danger" type="submit" disabled={submitting}>
          {submitting ? 'Bezig met verwijderen…' : 'Account definitief verwijderen'}
        </button>
        <Link className="button button-secondary button-block" to="/dashboard">
          Annuleren
        </Link>
      </form>
    </AuthLayout>
  )
}
