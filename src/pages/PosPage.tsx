import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { isApiError } from '../api/http'
import { posApi, type PosConnection, type PosConnectionsOverview, type PosProvider } from '../api/pos'
import { BackLink } from '../components/BackLink'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { ConfirmDeletePosDialog, ConnectionBadge, CredentialFields, PosOauthWaiting } from '../components/PosParts'
import { usePosOauth } from '../components/usePosOauth'
import { connectionName, initialCredentials, oauthOutcomeNotice, oauthStartErrorText, posErrorText } from '../lib/pos'
import { UpgradeLink } from '../components/UpgradeLink'
import { formatDateTime } from '../lib/format'

type Data = PosConnectionsOverview & { providers: PosProvider[] }
type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: Data }
type Notice = { tone: 'error' | 'success' | 'warning'; text: string }
type Busy = { id: number; action: 'test' | 'status' | 'delete' } | null

interface NewConnection {
  provider: string
  label: string
  external_location_id: string
  credentials: Record<string, string>
}

/** De pagina Financiële invoer, waar de knop "Kassakoppeling" staat. */
const POS_BACK_PATH = '/invoer'

const emptyForm = (provider?: PosProvider): NewConnection => ({
  provider: provider?.id ?? '',
  label: '',
  external_location_id: '',
  credentials: initialCredentials(provider?.fields ?? []),
})

/**
 * Kassakoppeling (via de knop op Financiële invoer): kies je kassasysteem, en
 * je koppelingen met testen, aan/uit en verwijderen. Omzet ophalen en bekijken
 * gebeurt per koppeling (PosConnectionPage).
 *
 * Een kassa met auth "oauth": klikken op het systeem opent meteen de
 * inlogpagina van die kassa (usePosOauth). Na het koppelen opent de app de
 * nieuwe koppeling. Een kassa met velden (auth "fields") opent een formulier.
 */
export function PosPage() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState<NewConnection>(emptyForm())
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [deleting, setDeleting] = useState<PosConnection | null>(null)
  /** Het systeem waarbij de gebruiker nu inlogt (voor de wachttekst). */
  const [loginProvider, setLoginProvider] = useState<PosProvider | null>(null)
  const action = useRef<AbortController | null>(null)
  const navigate = useNavigate()

  const oauth = usePosOauth({
    onDone: (status) => {
      const name = status.connection ? connectionName(status.connection) : 'De kassa'
      const outcome = oauthOutcomeNotice(status, name)
      if (status.status === 'connected' && status.connection) {
        navigate(`/kassa/${status.connection.id}`, { state: { notice: outcome } })
        return
      }
      setNotice(outcome)
    },
    onError: (err) => {
      const text = oauthStartErrorText(err)
      if (text) setNotice({ tone: 'error', text })
    },
  })

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    Promise.all([posApi.connections(controller.signal), posApi.providers(controller.signal)])
      .then(([overview, providers]) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data: { ...overview, providers: providers.providers } })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De kassakoppelingen konden niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => () => action.current?.abort(), [])

  const header = (
    <>
      <BackLink to={POS_BACK_PATH}>Financiële invoer</BackLink>
      <div className="page-header">
        <h1>Kassakoppeling</h1>
      </div>
    </>
  )

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Kassakoppelingen laden…" />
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
          <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const { data } = load
  const provider = data.providers.find((p) => p.id === form.provider)
  const atLimit = data.connections.length >= data.max_connections
  const loggingIn = oauth.flow.kind !== 'idle'

  const start = (): AbortController => {
    action.current?.abort()
    const controller = new AbortController()
    action.current = controller
    setNotice(null)
    return controller
  }

  /** Vervangt één koppeling in de lijst (na testen of aan/uit). */
  const replace = (connection: PosConnection) =>
    setLoad((current) =>
      current.kind === 'ready'
        ? { kind: 'ready', data: { ...current.data, connections: current.data.connections.map((c) => (c.id === connection.id ? connection : c)) } }
        : current,
    )

  const showError = (err: unknown, fallback: string) => {
    const text = posErrorText(err, fallback)
    if (text) setNotice({ tone: 'error', text })
  }

  /** Klik op een kassasysteem: inloggen bij die kassa, of het formulier met velden. */
  const choose = (chosen: PosProvider) => {
    action.current?.abort()
    setNotice(null)
    setFieldErrors({})
    if (chosen.auth === 'oauth') {
      setAdding(false)
      setLoginProvider(chosen)
      void oauth.start({ provider: chosen.id, label: '' })
      return
    }
    oauth.cancel()
    setForm(emptyForm(chosen))
    setAdding(true)
  }

  const closeForm = () => {
    action.current?.abort()
    setSaving(false)
    setFieldErrors({})
    setAdding(false)
  }

  const setField = (key: 'label' | 'external_location_id', value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const setCredential = (key: string, value: string) => {
    setForm((current) => ({ ...current, credentials: { ...current.credentials, [key]: value } }))
    setFieldErrors((current) => {
      const name = `credentials.${key}`
      if (!(name in current)) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const controller = start()
    setSaving(true)
    setFieldErrors({})

    posApi
      .create(form, controller.signal)
      .then(({ connection, test }) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data: { ...data, connections: [...data.connections, connection] } })
        setAdding(false)
        if (test?.ok) {
          setNotice({ tone: 'success', text: `${connectionName(connection)} is gekoppeld en de verbinding werkt. Elke avond wordt je omzet automatisch opgehaald.` })
        } else {
          setNotice({
            tone: 'warning',
            text: `${connectionName(connection)} is opgeslagen, maar de verbinding werkt nog niet: ${test?.error?.message ?? 'onbekende fout'} Pas de inloggegevens aan via Openen.`,
          })
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setFieldErrors(isApiError(err) ? (err.fields ?? {}) : {})
        showError(err, 'De kassa kon niet worden gekoppeld.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setSaving(false)
      })
  }

  const test = (connection: PosConnection) => {
    const controller = start()
    setBusy({ id: connection.id, action: 'test' })
    posApi
      .test(connection.id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        replace(result.connection)
        setNotice(
          result.ok
            ? { tone: 'success', text: `De verbinding met ${connectionName(result.connection)} werkt.` }
            : { tone: 'error', text: `De verbinding met ${connectionName(result.connection)} werkt niet: ${result.error?.message ?? 'onbekende fout'}` },
        )
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) showError(err, 'De verbinding kon niet getest worden.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(null)
      })
  }

  const toggle = (connection: PosConnection) => {
    const controller = start()
    const status = connection.status === 'disabled' ? 'active' : 'disabled'
    setBusy({ id: connection.id, action: 'status' })
    posApi
      .update(connection.id, { status }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        replace(result.connection)
        setNotice({
          tone: 'success',
          text: status === 'disabled' ? `${connectionName(result.connection)} staat uit; er wordt geen omzet meer opgehaald.` : `${connectionName(result.connection)} staat weer aan.`,
        })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) showError(err, 'De koppeling kon niet worden gewijzigd.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(null)
      })
  }

  const remove = () => {
    if (!deleting) return
    const target = deleting
    const controller = start()
    setBusy({ id: target.id, action: 'delete' })
    posApi
      .remove(target.id, controller.signal)
      .then(() => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data: { ...data, connections: data.connections.filter((c) => c.id !== target.id) } })
        setDeleting(null)
        setNotice({ tone: 'success', text: `${connectionName(target)} is verwijderd.` })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setDeleting(null)
        showError(err, 'De koppeling kon niet worden verwijderd.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(null)
      })
  }

  return (
    <main className="content">
      {header}

      {notice && (
        <p className={`alert alert-${notice.tone}`} role={notice.tone === 'success' ? 'status' : 'alert'}>
          {notice.text}
        </p>
      )}

      <section className="card">
        <h2>Kies je kassasysteem</h2>
        <p className="muted small">
          Koppel je kassa: elke avond om 23:00 wordt de omzet van vandaag en de dagen ervoor opgehaald en verwerkt in je dagregistraties. Is je zaak
          later open, dan wordt de dag de volgende avond bijgewerkt. Wat je zelf invoert of aanpast, gaat altijd voor.
        </p>
        {!data.can_use && (
          <>
            <p className="alert alert-info">Kassakoppelingen zitten in de pakketten Plus en Pro.</p>
            <UpgradeLink />
          </>
        )}
        {data.can_use && data.providers.length === 0 && <p className="alert alert-info">Er zijn op dit moment nog geen kassa's beschikbaar om te koppelen.</p>}
        {data.can_use && atLimit && <p className="muted small">Je hebt het maximum van {data.max_connections} koppelingen bereikt.</p>}
        {data.can_use && oauth.flow.kind === 'waiting' && (
          <PosOauthWaiting providerLabel={loginProvider?.label ?? 'de kassa'} opened={oauth.flow.opened} onReopen={oauth.reopen} onCancel={oauth.cancel} />
        )}
        {data.can_use && data.providers.length > 0 && oauth.flow.kind !== 'waiting' && (
          <ul className="pos-providers">
            {data.providers.map((p) => {
              const starting = oauth.flow.kind === 'starting' && loginProvider?.id === p.id
              const selected = adding && form.provider === p.id
              return (
                <li key={p.id}>
                  <button
                    className={`pos-provider${selected ? ' active' : ''}`}
                    type="button"
                    disabled={atLimit || loggingIn || saving}
                    aria-pressed={p.auth === 'oauth' ? undefined : selected}
                    onClick={() => choose(p)}
                  >
                    <ProviderIcon provider={p} />
                    <span className="pos-provider-text">
                      <strong>{p.label}</strong>
                      <small className="muted">{starting ? 'Inlogpagina openen…' : p.auth === 'oauth' ? `Inloggen bij ${p.label}` : 'Koppelen met inloggegevens'}</small>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {adding && provider && (
        <section className="card">
          <h2>{provider.label} koppelen</h2>
          <form className="form" onSubmit={submit} noValidate>
            <label className="field" htmlFor="pos-label">
              <span>Naam (optioneel)</span>
              <input id="pos-label" type="text" maxLength={100} placeholder={provider.label} value={form.label} onChange={(e) => setField('label', e.target.value)} />
            </label>
            <label className="field" htmlFor="pos-location">
              <span>Locatie-ID (optioneel)</span>
              <input id="pos-location" type="text" maxLength={191} value={form.external_location_id} onChange={(e) => setField('external_location_id', e.target.value)} />
              <small className="field-hint">Alleen nodig als je kassa meerdere vestigingen heeft.</small>
            </label>
            <CredentialFields fields={provider.fields} values={form.credentials} errors={fieldErrors} editing={false} onChange={setCredential} />
            <div className="button-row">
              <button className="button button-primary" type="submit" disabled={saving}>
                {saving ? 'Koppelen…' : 'Koppelen en testen'}
              </button>
              <button className="button button-secondary" type="button" onClick={closeForm}>
                Annuleren
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="card">
        <h2>Je koppelingen</h2>
        {data.connections.length === 0 ? (
          <p className="muted">Je hebt nog geen kassa gekoppeld.</p>
        ) : (
          <ul className="stack pos-connections">
            {data.connections.map((connection) => {
              const isBusy = busy?.id === connection.id
              return (
                <li key={connection.id} className="advice">
                  <div className="advice-head">
                    <strong>{connectionName(connection)}</strong>
                    <ConnectionBadge connection={connection} />
                  </div>
                  <small className="muted">
                    {connection.provider_label}
                    {connection.external_location_id ? ` · locatie ${connection.external_location_id}` : ''}
                  </small>
                  <small>{connection.last_success_at ? `Laatst opgehaald: ${formatDateTime(connection.last_success_at)}` : 'Nog geen omzet opgehaald.'}</small>
                  {connection.last_error && <small className="field-error">{connection.last_error.message}</small>}
                  {!connection.provider_available && <small className="muted">Deze kassa wordt niet meer ondersteund. Je kunt de koppeling alleen nog bekijken en verwijderen.</small>}
                  <div className="button-row">
                    <Link className="button button-secondary button-small" to={`/kassa/${connection.id}`}>
                      Openen
                    </Link>
                    {data.can_use && connection.provider_available && connection.status !== 'disabled' && (
                      <button className="button button-secondary button-small" type="button" disabled={isBusy} onClick={() => test(connection)}>
                        {isBusy && busy?.action === 'test' ? 'Testen…' : 'Verbinding testen'}
                      </button>
                    )}
                    {data.can_use && connection.provider_available && (
                      <button className="button button-secondary button-small" type="button" disabled={isBusy} onClick={() => toggle(connection)}>
                        {connection.status === 'disabled' ? 'Inschakelen' : 'Uitschakelen'}
                      </button>
                    )}
                    <button className="button button-link button-small" type="button" disabled={isBusy} onClick={() => setDeleting(connection)}>
                      Verwijderen
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {deleting && <ConfirmDeletePosDialog name={connectionName(deleting)} busy={busy?.action === 'delete'} onConfirm={remove} onCancel={() => setDeleting(null)} />}
    </main>
  )
}

/** Logo van de kassa, of de beginletter als er geen is (of het niet laadt). */
function ProviderIcon({ provider }: { provider: PosProvider }) {
  const [failed, setFailed] = useState(false)
  if (provider.icon && !failed) {
    return <img className="pos-provider-icon pos-provider-logo" src={provider.icon} alt="" width={40} height={40} onError={() => setFailed(true)} />
  }
  return (
    <span className="pos-provider-icon" aria-hidden="true">
      {provider.label.trim().charAt(0).toUpperCase()}
    </span>
  )
}
