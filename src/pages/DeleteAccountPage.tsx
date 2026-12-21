import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { deleteAccount, getDeletePreview } from '../api/account'
import { isApiError, type DeleteBlock } from '../api/http'
import { useAuth } from '../auth/authContext'
import { endLocalSession } from '../auth/session'
import { AuthLayout } from '../components/AuthLayout'
import { FieldError } from '../components/FieldError'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { sitePage } from '../config'
import { formatCents, formatDay, formatWait } from '../lib/format'
import { openExternal } from '../native/openExternal'

type Errors = { password?: string; confirm_email?: string; confirm?: string; code?: string }

type PreviewState =
  | { kind: 'loading' }
  | { kind: 'ready'; twoFactorRequired: boolean }
  | { kind: 'blocked'; block: DeleteBlock }
  | { kind: 'error'; message: string }

export function DeleteAccountPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<PreviewState>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  const [confirmEmail, setConfirmEmail] = useState('')
  const [password, setPassword] = useState('')
  const [understood, setUnderstood] = useState(false)
  /** Gezet na 400 hw_account_delete_2fa_required: dan vraagt het scherm de code. */
  const [challengeToken, setChallengeToken] = useState<string | null>(null)
  /** true = de code-stap is niet meer bruikbaar; eerst een nieuwe code aanvragen. */
  const [codeExpired, setCodeExpired] = useState(false)
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const codeStep = challengeToken !== null || codeExpired

  useEffect(() => {
    const controller = new AbortController()
    setPreview({ kind: 'loading' })

    getDeletePreview(controller.signal)
      .then((data) => {
        if (data.can_delete) {
          setPreview({ kind: 'ready', twoFactorRequired: data.two_factor_required })
        } else {
          setPreview({
            kind: 'blocked',
            block: { reason: data.blocked_reason ?? 'unknown', until: data.blocked_until, minimumTerm: data.minimum_term },
          })
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        // Sessie verlopen: AuthContext stuurt al naar /login.
        if (isApiError(err) && err.status === 401) return
        // Oudere server zonder preview: het formulier tonen; de server controleert alles opnieuw.
        if (isApiError(err) && err.status === 404) {
          setPreview({ kind: 'ready', twoFactorRequired: false })
          return
        }
        setPreview({ kind: 'error', message: isApiError(err) ? err.message : 'Het verwijderscherm kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  function resetCodeStep() {
    setChallengeToken(null)
    setCodeExpired(false)
    setCode('')
    setNotice(null)
  }

  async function submit(withCode: boolean) {
    setSubmitting(true)
    setError(null)
    try {
      await deleteAccount({
        password,
        confirmEmail: confirmEmail.trim(),
        ...(withCode && challengeToken ? { challengeToken, code } : {}),
      })
      // Eerst naar de (onbeveiligde) bevestiging, dan de lokale tokens wissen.
      navigate('/account-verwijderd', { replace: true })
      await endLocalSession()
    } catch (err) {
      handleError(err)
    } finally {
      setSubmitting(false)
    }
  }

  function handleError(err: unknown) {
    if (isApiError(err) && err.code === 'hw_account_delete_2fa_required' && err.challengeToken) {
      setChallengeToken(err.challengeToken)
      setCodeExpired(false)
      setCode('')
      setErrors({})
      setNotice(err.message || 'We hebben een verificatiecode naar je e-mailadres gestuurd.')
      return
    }
    if (isApiError(err) && err.status === 409 && err.deleteBlock) {
      resetCodeStep()
      setPassword('')
      setPreview({ kind: 'blocked', block: err.deleteBlock })
      return
    }
    if (isApiError(err) && err.code.startsWith('hw_2fa_') && err.status === 400) {
      setCode('')
      if (err.restartTwoFactor) {
        setChallengeToken(null)
        setCodeExpired(true)
        setNotice(null)
        setError(err.message || 'De verificatiecode is niet meer geldig. Vraag een nieuwe code aan.')
      } else {
        setErrors({ code: 'De code klopt niet. Controleer de code in je e-mail en probeer het opnieuw.' })
      }
      return
    }

    // Vanaf hier: terug naar het formulier.
    resetCodeStep()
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
  }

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

    await submit(false)
  }

  async function handleCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || !challengeToken) return
    if (code.length !== 6) {
      setErrors({ code: 'Vul de 6 cijfers uit de e-mail in.' })
      return
    }
    setErrors({})
    await submit(true)
  }

  async function requestNewCode() {
    if (submitting) return
    setChallengeToken(null)
    setErrors({})
    await submit(false)
  }

  if (preview.kind === 'loading') {
    return (
      <AuthLayout title="Account verwijderen">
        <FullPageSpinner label="Laden…" />
      </AuthLayout>
    )
  }

  if (preview.kind === 'error') {
    return (
      <AuthLayout title="Account verwijderen">
        <p className="alert alert-error" role="alert">
          {preview.message}
        </p>
        <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
          Opnieuw proberen
        </button>
        <Link className="button button-secondary button-block" to="/dashboard">
          Terug naar dashboard
        </Link>
      </AuthLayout>
    )
  }

  if (preview.kind === 'blocked') {
    return (
      <AuthLayout title="Account verwijderen">
        <BlockedNotice block={preview.block} />
        <Link className="button button-secondary button-block" to="/dashboard">
          Terug naar dashboard
        </Link>
      </AuthLayout>
    )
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

      {notice && (
        <p className="alert alert-info" role="status">
          {notice}
        </p>
      )}

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {codeStep ? (
        <>
          {challengeToken && (
            <form className="form" onSubmit={handleCodeSubmit} noValidate>
              <label className="field">
                <span>Verificatiecode</span>
                <input
                  className="code-input"
                  type="text"
                  name="code"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  value={code}
                  aria-invalid={!!errors.code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                <FieldError message={errors.code} />
              </label>

              <button className="button button-danger" type="submit" disabled={submitting || code.length !== 6}>
                {submitting ? 'Bezig met verwijderen…' : 'Account definitief verwijderen'}
              </button>
            </form>
          )}
          <button className="button button-link" type="button" onClick={() => void requestNewCode()} disabled={submitting}>
            Nieuwe code aanvragen
          </button>
          <button
            className="button button-secondary button-block"
            type="button"
            onClick={() => {
              resetCodeStep()
              setPassword('')
              setError(null)
            }}
            disabled={submitting}
          >
            Annuleren
          </button>
        </>
      ) : (
        <form className="form" onSubmit={handleSubmit} noValidate>
          {preview.twoFactorRequired && (
            <p className="muted">Je hebt tweestapsverificatie aan. Na deze stap sturen we je een code per e-mail.</p>
          )}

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
            {submitting
              ? 'Bezig…'
              : preview.twoFactorRequired
                ? 'Verder met verificatiecode'
                : 'Account definitief verwijderen'}
          </button>
          <Link className="button button-secondary button-block" to="/dashboard">
            Annuleren
          </Link>
        </form>
      )}
    </AuthLayout>
  )
}

/** Waarom het account nu niet verwijderd kan worden. */
function BlockedNotice({ block }: { block: DeleteBlock }) {
  if (block.reason === 'minimum_term_active') {
    const term = block.minimumTerm
    const until = block.until ?? term?.ends_at ?? null
    const date = until ? formatDay(until) : null

    return (
      <>
        <p className="alert alert-warning" role="alert">
          {date
            ? `Je abonnement heeft een minimumtermijn tot ${date}. Tot die datum kun je je account niet verwijderen.`
            : 'Je abonnement heeft een lopende minimumtermijn. Zolang die loopt, kun je je account niet verwijderen.'}
        </p>
        {term && term.remaining_payments > 0 && (
          <p className="muted">
            Nog {term.remaining_payments} {term.remaining_payments === 1 ? 'termijn' : 'termijnen'} van{' '}
            {formatCents(term.amount_cents, term.currency)}.
          </p>
        )}
        {term?.cancellation_requested ? (
          <p>
            Je hebt je abonnement al opgezegd. Het stopt {date ? `op ${date}` : 'aan het einde van de termijn'}. Daarna kun je je
            account hier verwijderen.
          </p>
        ) : (
          <>
            <p>
              Je kunt je abonnement wel nu al opzeggen. Het stopt dan aan het einde van de minimumtermijn, en daarna kun je je
              account hier verwijderen.
            </p>
            <button className="button button-primary" type="button" onClick={() => void openExternal(sitePage('mijn-abonnement'))}>
              Abonnement opzeggen op de website
            </button>
          </>
        )}
      </>
    )
  }

  if (block.reason === 'admin') {
    return (
      <p className="alert alert-warning" role="alert">
        Een beheerdersaccount kan niet via de app worden verwijderd.
      </p>
    )
  }

  return (
    <p className="alert alert-warning" role="alert">
      Je account kan nu niet worden verwijderd. Neem contact op met support.
    </p>
  )
}
