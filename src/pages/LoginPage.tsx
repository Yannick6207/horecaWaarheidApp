import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { isApiError } from '../api/http'
import { useAuth } from '../auth/authContext'
import { AuthLayout } from '../components/AuthLayout'
import { formatWait } from '../lib/format'

/** Bewust één melding: verraadt niet of het account bestaat. */
const GENERIC_LOGIN_ERROR = 'Inloggen is niet gelukt. Controleer je e-mailadres en wachtwoord en probeer het opnieuw.'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Unix-tijd in ms tot wanneer inloggen geblokkeerd is (429). */
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const secondsLeft = blockedUntil ? Math.max(0, Math.ceil((blockedUntil - now) / 1000)) : 0
  const blocked = secondsLeft > 0

  useEffect(() => {
    if (!blockedUntil) return
    const timer = window.setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (t >= blockedUntil) {
        setBlockedUntil(null)
        window.clearInterval(timer)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [blockedUntil])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || blocked) return

    setSubmitting(true)
    setError(null)
    try {
      const result = await login(email.trim(), password)
      navigate(result === 'two_factor_required' ? '/2fa' : '/dashboard', { replace: true })
    } catch (err) {
      setPassword('')
      if (isApiError(err) && err.status === 429 && err.retryAfter) {
        setNow(Date.now())
        setBlockedUntil(Date.now() + err.retryAfter * 1000)
      } else if (isApiError(err) && err.status === 429) {
        // Bijv. hw_2fa_rate_limited: geen Retry-After, wel een duidelijke melding.
        setError(err.message)
      } else if (isApiError(err) && (err.status === 401 || err.status === 403 || err.status === 400)) {
        setError(GENERIC_LOGIN_ERROR)
      } else if (isApiError(err) && err.status === 0) {
        setError(err.message)
      } else {
        setError('Er ging iets mis. Probeer het later opnieuw.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout title="Inloggen" subtitle="Log in met je Horecawaarheid-account.">
      {blocked && (
        <p className="alert alert-warning" role="alert">
          Te veel inlogpogingen. Probeer het opnieuw over <strong>{formatWait(secondsLeft)}</strong>.
        </p>
      )}

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      <form className="form" onSubmit={handleSubmit}>
        <label className="field">
          <span>E-mailadres</span>
          <input
            type="email"
            name="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <label className="field">
          <span>Wachtwoord</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        <button className="button button-primary" type="submit" disabled={submitting || blocked}>
          {submitting ? 'Bezig met inloggen…' : 'Inloggen'}
        </button>
      </form>

      <p className="auth-switch">
        Nog geen account? <Link to="/registreren">Account aanmaken</Link>
      </p>
    </AuthLayout>
  )
}
