import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { isApiError } from '../api/http'
import { useAuth } from '../auth/authContext'
import { AuthLayout } from '../components/AuthLayout'

export function TwoFactorPage() {
  const { challenge, verifyTwoFactor, cancelTwoFactor } = useAuth()
  const navigate = useNavigate()

  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** true = deze code-stap is niet meer bruikbaar (verlopen/geblokkeerd). */
  const [mustRestart, setMustRestart] = useState(false)

  if (!challenge) return <Navigate to="/login" replace />

  function backToLogin() {
    cancelTwoFactor()
    navigate('/login', { replace: true })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || mustRestart) return

    const clean = code.replace(/\D/g, '')
    if (clean.length !== 6) {
      setError('Vul de 6 cijfers uit de e-mail in.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      await verifyTwoFactor(clean)
      navigate('/dashboard', { replace: true })
    } catch (err) {
      setCode('')
      if (isApiError(err) && err.restartLogin) {
        // hw_2fa_expired, hw_2fa_locked, hw_2fa_user_missing
        setMustRestart(true)
        setError(err.message || 'Deze code is niet meer geldig. Log opnieuw in.')
      } else if (isApiError(err) && err.code === 'hw_2fa_invalid') {
        setError('De code klopt niet. Controleer de code in je e-mail en probeer het opnieuw.')
      } else if (isApiError(err) && err.status === 429) {
        setError('Te veel pogingen. Wacht even en probeer het later opnieuw.')
      } else if (isApiError(err) && err.code === 'hw_api_invalid_login') {
        setMustRestart(true)
        setError('Inloggen is niet gelukt. Log opnieuw in.')
      } else if (isApiError(err)) {
        setError(err.message)
      } else {
        setError('Er ging iets mis. Probeer het opnieuw.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout
      title="Verificatiecode"
      subtitle="We hebben een code van 6 cijfers naar je e-mailadres gestuurd. De code is 10 minuten geldig."
    >
      {error && (
        <p className={`alert ${mustRestart ? 'alert-warning' : 'alert-error'}`} role="alert">
          {error}
        </p>
      )}

      {mustRestart ? (
        <button className="button button-primary" type="button" onClick={backToLogin}>
          Opnieuw inloggen
        </button>
      ) : (
        <form className="form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Code</span>
            <input
              className="code-input"
              type="text"
              name="code"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </label>

          <button className="button button-primary" type="submit" disabled={submitting || code.length !== 6}>
            {submitting ? 'Controleren…' : 'Bevestigen'}
          </button>
        </form>
      )}

      {!mustRestart && (
        <button className="button button-link" type="button" onClick={backToLogin}>
          Terug naar inloggen
        </button>
      )}
    </AuthLayout>
  )
}
