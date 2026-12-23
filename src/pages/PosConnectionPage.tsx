import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useParams } from 'react-router'
import { isApiError } from '../api/http'
import { posApi, type PosConnection, type PosImportResult, type PosProvider, type PosRevenueDay, type PosRevenueOverview } from '../api/pos'
import { BackLink } from '../components/BackLink'
import { FieldError } from '../components/FieldError'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { ConnectionBadge, CredentialFields, PosOauthWaiting, SyncStatus } from '../components/PosParts'
import { usePosOauth } from '../components/usePosOauth'
import { connectionName, initialCredentials, needsReauthorization, oauthOutcomeNotice, oauthStartErrorText, posErrorText, type PosNotice } from '../lib/pos'
import { formatCents, formatDateTime, formatDay, shiftDay, toYmd } from '../lib/format'

type Data = { connection: PosConnection; provider: PosProvider | null; canUse: boolean }
type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'missing' } | { kind: 'ready'; data: Data }
type Notice = PosNotice
type RevenueLoad = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: PosRevenueOverview }

/** Maximaal aantal dagen per handmatige import en per omzetoverzicht (zoals de server). */
const MAX_IMPORT_DAYS = 31
const MAX_REVENUE_DAYS = 92

const vatRate = (rate: number) => `${(rate / 100).toLocaleString('nl-NL')}%`

/** Aantal dagen van from t/m to, of 0 als de periode ongeldig is. */
function periodDays(from: string, to: string): number {
  const start = Date.parse(`${from}T12:00:00`)
  const end = Date.parse(`${to}T12:00:00`)
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0
  return Math.round((end - start) / 86_400_000) + 1
}

/** Melding die PosPage meegeeft na het koppelen via inloggen (navigate state). */
function noticeFromState(state: unknown): Notice | null {
  const notice = state && typeof state === 'object' ? (state as { notice?: Notice }).notice : undefined
  return notice && typeof notice.text === 'string' ? notice : null
}

/**
 * Eén kassakoppeling: gegevens en bewerken, omzet ophalen, en de opgehaalde
 * omzet met de syncstatus per dag. Bij een kassa met inloggen (auth oauth)
 * "Opnieuw inloggen" in plaats van inloggegevens wijzigen.
 */
export function PosConnectionPage() {
  const { id: idParam } = useParams()
  const routeState = useLocation().state as unknown
  const id = Number(idParam)
  const today = toYmd(new Date())
  const yesterday = shiftDay(today, -1)

  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(() => noticeFromState(routeState))
  const [busy, setBusy] = useState<'save' | 'test' | 'import' | null>(null)
  const action = useRef<AbortController | null>(null)

  const oauth = usePosOauth({
    onDone: (status) => {
      if (status.status === 'connected' && status.connection) {
        const updated = status.connection
        setLoad((current) => (current.kind === 'ready' ? { kind: 'ready', data: { ...current.data, connection: updated } } : current))
        setNotice(oauthOutcomeNotice(status, connectionName(updated), true))
      } else {
        setNotice(oauthOutcomeNotice(status, 'de kassa', true))
      }
    },
    onError: (err) => {
      const text = oauthStartErrorText(err)
      if (text) setNotice({ tone: 'error', text })
    },
  })

  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState('')
  const [location, setLocation] = useState('')
  const [changeCredentials, setChangeCredentials] = useState(false)
  const [credentials, setCredentials] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const [importFrom, setImportFrom] = useState(shiftDay(yesterday, -6))
  const [importTo, setImportTo] = useState(yesterday)
  const [importResult, setImportResult] = useState<PosImportResult | null>(null)

  const [revenueFrom, setRevenueFrom] = useState(shiftDay(today, -13))
  const [revenueTo, setRevenueTo] = useState(today)
  const [revenuePeriod, setRevenuePeriod] = useState({ from: shiftDay(today, -13), to: today })
  const [revenue, setRevenue] = useState<RevenueLoad>({ kind: 'loading' })
  const [revenueKey, setRevenueKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })
    if (!Number.isInteger(id) || id <= 0) {
      setLoad({ kind: 'missing' })
      return () => controller.abort()
    }

    Promise.all([posApi.connections(controller.signal), posApi.providers(controller.signal)])
      .then(([overview, providers]) => {
        if (controller.signal.aborted) return
        const connection = overview.connections.find((c) => c.id === id)
        if (!connection) {
          setLoad({ kind: 'missing' })
          return
        }
        setLoad({ kind: 'ready', data: { connection, provider: providers.providers.find((p) => p.id === connection.provider) ?? null, canUse: overview.can_use } })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De kassakoppeling kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [id, reloadKey])

  useEffect(() => {
    if (!Number.isInteger(id) || id <= 0) return
    const controller = new AbortController()
    setRevenue({ kind: 'loading' })

    posApi
      .revenue(id, revenuePeriod, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRevenue({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setRevenue({ kind: 'error', message: isApiError(err) ? err.message : 'De opgehaalde omzet kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [id, revenuePeriod, revenueKey])

  useEffect(() => () => action.current?.abort(), [])

  const back = <BackLink to="/kassa">Kassakoppeling</BackLink>

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {back}
        <FullPageSpinner label="Kassakoppeling laden…" />
      </main>
    )
  }

  if (load.kind === 'missing' || load.kind === 'error') {
    return (
      <main className="content">
        {back}
        <section className="card">
          <p className="alert alert-error" role="alert">
            {load.kind === 'missing' ? 'Deze kassakoppeling bestaat niet (meer).' : load.message}
          </p>
          {load.kind === 'error' && (
            <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
              Opnieuw proberen
            </button>
          )}
        </section>
      </main>
    )
  }

  const { connection, provider, canUse } = load.data
  const usable = canUse && connection.provider_available
  const isOauth = connection.auth === 'oauth'
  const reauthorize = needsReauthorization(connection)

  const loginAgain = () => {
    action.current?.abort()
    setBusy(null)
    setNotice(null)
    void oauth.start({ connection_id: connection.id })
  }
  const active = connection.status !== 'disabled'

  const start = (kind: 'save' | 'test' | 'import'): AbortController => {
    action.current?.abort()
    const controller = new AbortController()
    action.current = controller
    setBusy(kind)
    setNotice(null)
    return controller
  }

  const finish = (controller: AbortController) => {
    if (!controller.signal.aborted) setBusy(null)
  }

  const setConnection = (next: PosConnection) => setLoad({ kind: 'ready', data: { ...load.data, connection: next } })

  const showError = (err: unknown, fallback: string) => {
    const text = posErrorText(err, fallback)
    if (text) setNotice({ tone: 'error', text })
  }

  const startEditing = () => {
    setLabel(connection.label)
    setLocation(connection.external_location_id)
    setChangeCredentials(false)
    setCredentials(initialCredentials(provider?.fields ?? []))
    setFieldErrors({})
    setNotice(null)
    setEditing(true)
  }

  const cancelEditing = () => {
    action.current?.abort()
    setBusy(null)
    setFieldErrors({})
    setEditing(false)
  }

  const setCredential = (key: string, value: string) => {
    setCredentials((current) => ({ ...current, [key]: value }))
    setFieldErrors((current) => {
      const name = `credentials.${key}`
      if (!(name in current)) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    const controller = start('save')
    setFieldErrors({})
    posApi
      .update(connection.id, { label, external_location_id: location, ...(changeCredentials ? { credentials } : {}) }, controller.signal)
      .then(({ connection: updated, test }) => {
        if (controller.signal.aborted) return
        setConnection(updated)
        setEditing(false)
        if (!test) setNotice({ tone: 'success', text: 'De koppeling is opgeslagen.' })
        else if (test.ok) setNotice({ tone: 'success', text: 'De koppeling is opgeslagen en de verbinding werkt.' })
        else setNotice({ tone: 'warning', text: `De koppeling is opgeslagen, maar de verbinding werkt niet: ${test.error?.message ?? 'onbekende fout'}` })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setFieldErrors(isApiError(err) ? (err.fields ?? {}) : {})
        showError(err, 'De koppeling kon niet worden opgeslagen.')
      })
      .finally(() => finish(controller))
  }

  const test = () => {
    const controller = start('test')
    posApi
      .test(connection.id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setConnection(result.connection)
        setNotice(result.ok ? { tone: 'success', text: 'De verbinding werkt.' } : { tone: 'error', text: `De verbinding werkt niet: ${result.error?.message ?? 'onbekende fout'}` })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) showError(err, 'De verbinding kon niet getest worden.')
      })
      .finally(() => finish(controller))
  }

  const importDays = periodDays(importFrom, importTo)
  const importInvalid = importDays === 0 || importDays > MAX_IMPORT_DAYS || importTo > today

  const runImport = (event: FormEvent) => {
    event.preventDefault()
    if (importInvalid) return
    const controller = start('import')
    setImportResult(null)
    posApi
      .importRevenue(connection.id, { from: importFrom, to: importTo }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setConnection(result.connection)
        setImportResult(result)
        setRevenueKey((k) => k + 1)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) showError(err, 'De omzet kon niet worden opgehaald.')
      })
      .finally(() => finish(controller))
  }

  const revenueDays = periodDays(revenueFrom, revenueTo)
  const revenueInvalid = revenueDays === 0 || revenueDays > MAX_REVENUE_DAYS || revenueTo > today

  const showRevenue = (event: FormEvent) => {
    event.preventDefault()
    if (!revenueInvalid) setRevenuePeriod({ from: revenueFrom, to: revenueTo })
  }

  return (
    <main className="content">
      {back}
      <div className="page-header">
        <h1>{connectionName(connection)}</h1>
      </div>

      {notice && (
        <p className={`alert alert-${notice.tone}`} role={notice.tone === 'success' ? 'status' : 'alert'}>
          {notice.text}
        </p>
      )}

      {editing ? (
        <section className="card">
          <h2>Koppeling bewerken</h2>
          <form className="form" onSubmit={save} noValidate>
            <label className="field" htmlFor="pos-edit-label">
              <span>Naam (optioneel)</span>
              <input id="pos-edit-label" type="text" maxLength={100} placeholder={connection.provider_label} value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
            {!isOauth && (
              <label className="field" htmlFor="pos-edit-location">
                <span>Locatie-ID (optioneel)</span>
                <input id="pos-edit-location" type="text" maxLength={191} value={location} onChange={(e) => setLocation(e.target.value)} />
              </label>
            )}
            {!isOauth && provider && provider.fields.length > 0 && (
              <label className="checkbox">
                <input type="checkbox" checked={changeCredentials} onChange={(e) => setChangeCredentials(e.target.checked)} />
                <span>Inloggegevens wijzigen</span>
              </label>
            )}
            {changeCredentials && provider && (
              <>
                <p className="muted small">De nieuwe inloggegevens vervangen de oude en worden meteen getest. Vul de velden die geen geheim zijn opnieuw in.</p>
                <CredentialFields fields={provider.fields} values={credentials} errors={fieldErrors} editing onChange={setCredential} />
                <FieldError message={fieldErrors.credentials} />
              </>
            )}
            <div className="button-row">
              <button className="button button-primary" type="submit" disabled={busy === 'save'}>
                {busy === 'save' ? 'Opslaan…' : 'Opslaan'}
              </button>
              <button className="button button-secondary" type="button" onClick={cancelEditing}>
                Annuleren
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section className="card">
          <h2>Koppeling</h2>
          <dl className="details">
            <div>
              <dt>Kassa</dt>
              <dd>{connection.provider_label}</dd>
            </div>
            {connection.external_location_id && (
              <div>
                <dt>Locatie-ID</dt>
                <dd>{connection.external_location_id}</dd>
              </div>
            )}
            <div>
              <dt>Status</dt>
              <dd>
                <ConnectionBadge connection={connection} />
              </dd>
            </div>
            <div>
              <dt>Laatst opgehaald</dt>
              <dd>{connection.last_success_at ? formatDateTime(connection.last_success_at) : 'Nog niet'}</dd>
            </div>
            {connection.last_attempt_at && (
              <div>
                <dt>Laatste poging</dt>
                <dd>{formatDateTime(connection.last_attempt_at)}</dd>
              </div>
            )}
          </dl>
          {connection.last_error && (
            <p className="alert alert-error" role="alert">
              {connection.last_error.message}
            </p>
          )}
          {!connection.provider_available && <p className="alert alert-info">Deze kassa wordt niet meer ondersteund. Je kunt de koppeling alleen nog bekijken en verwijderen.</p>}
          {!canUse && <p className="alert alert-info">Kassakoppelingen zitten in de pakketten Plus en Pro. Je opgehaalde omzet blijft zichtbaar.</p>}
          {reauthorize && usable && <p className="muted small">Log opnieuw in bij {connection.provider_label} om de koppeling te herstellen.</p>}
          {usable && oauth.flow.kind === 'waiting' && (
            <PosOauthWaiting providerLabel={connection.provider_label} opened={oauth.flow.opened} onReopen={oauth.reopen} onCancel={oauth.cancel} />
          )}
          {usable && oauth.flow.kind !== 'waiting' && (
            <div className="button-row">
              {isOauth && (
                <button className={`button ${reauthorize ? 'button-primary' : 'button-secondary'}`} type="button" onClick={loginAgain} disabled={oauth.flow.kind === 'starting'}>
                  {oauth.flow.kind === 'starting' ? 'Inloggen starten…' : 'Opnieuw inloggen'}
                </button>
              )}
              <button className="button button-secondary" type="button" onClick={startEditing}>
                Bewerken
              </button>
              {active && (
                <button className="button button-secondary" type="button" onClick={test} disabled={busy === 'test'}>
                  {busy === 'test' ? 'Testen…' : 'Verbinding testen'}
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {usable && (
        <section className="card">
          <h2>Omzet ophalen</h2>
          {active ? (
            <form className="form" onSubmit={runImport} noValidate>
              <p className="muted small">Haal omzet op voor een periode van hoogstens {MAX_IMPORT_DAYS} dagen, bijvoorbeeld na het koppelen. Dagen die je zelf hebt ingevoerd, blijven ongewijzigd.</p>
              <div className="form-grid">
                <label className="field" htmlFor="pos-import-from">
                  <span>Van</span>
                  <input id="pos-import-from" type="date" max={today} value={importFrom} onChange={(e) => setImportFrom(e.target.value)} />
                </label>
                <label className="field" htmlFor="pos-import-to">
                  <span>Tot en met</span>
                  <input id="pos-import-to" type="date" max={today} value={importTo} onChange={(e) => setImportTo(e.target.value)} />
                </label>
              </div>
              {importInvalid && <FieldError message={`Kies een periode van 1 tot ${MAX_IMPORT_DAYS} dagen, niet in de toekomst.`} />}
              <div className="button-row">
                <button className="button button-primary" type="submit" disabled={busy === 'import' || importInvalid}>
                  {busy === 'import' ? 'Omzet ophalen…' : 'Omzet ophalen'}
                </button>
              </div>
            </form>
          ) : (
            <p className="muted">Deze koppeling staat uit. Zet hem aan in het overzicht om omzet op te halen.</p>
          )}
          {importResult && <ImportSummary result={importResult} />}
        </section>
      )}

      <section className="card">
        <h2>Opgehaalde omzet</h2>
        <form className="form" onSubmit={showRevenue} noValidate>
          <div className="form-grid">
            <label className="field" htmlFor="pos-revenue-from">
              <span>Van</span>
              <input id="pos-revenue-from" type="date" max={today} value={revenueFrom} onChange={(e) => setRevenueFrom(e.target.value)} />
            </label>
            <label className="field" htmlFor="pos-revenue-to">
              <span>Tot en met</span>
              <input id="pos-revenue-to" type="date" max={today} value={revenueTo} onChange={(e) => setRevenueTo(e.target.value)} />
            </label>
          </div>
          {revenueInvalid && <FieldError message={`Kies een periode van 1 tot ${MAX_REVENUE_DAYS} dagen, niet in de toekomst.`} />}
          <div className="button-row">
            <button className="button button-secondary" type="submit" disabled={revenueInvalid}>
              Tonen
            </button>
          </div>
        </form>
        <RevenueList state={revenue} onRetry={() => setRevenueKey((k) => k + 1)} />
      </section>
    </main>
  )
}

function ImportSummary({ result }: { result: PosImportResult }) {
  const failedDay = result.days.find((day) => !day.ok)
  return (
    <div className="stack pos-import-result" aria-live="polite">
      <p className={`alert ${result.ok ? 'alert-success' : 'alert-error'}`} role={result.ok ? 'status' : 'alert'}>
        {result.ok
          ? `${result.imported} ${result.imported === 1 ? 'dag' : 'dagen'} opgehaald.`
          : `${result.imported} ${result.imported === 1 ? 'dag' : 'dagen'} opgehaald; daarna gestopt: ${failedDay?.error?.message ?? 'onbekende fout'}`}
      </p>
      <ul className="list">
        {result.days.map((day) => (
          <li key={day.date} className="stack-tight pos-import-day">
            <strong>{formatDay(day.date)}</strong>
            {day.ok ? (
              <SyncStatus status={day.sync_status} label={day.sync_status_label} />
            ) : (
              <span className="pos-sync">
                <span className="badge tone-red">Mislukt</span> <small>{day.error?.message}</small>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function RevenueList({ state, onRetry }: { state: RevenueLoad; onRetry: () => void }) {
  if (state.kind === 'loading') return <FullPageSpinner label="Omzet laden…" />
  if (state.kind === 'error') {
    return (
      <>
        <p className="alert alert-error" role="alert">
          {state.message}
        </p>
        <button className="button button-secondary" type="button" onClick={onRetry}>
          Opnieuw proberen
        </button>
      </>
    )
  }
  if (state.data.days.length === 0) return <p className="muted">Nog geen omzet opgehaald in deze periode.</p>

  return (
    <ul className="stack pos-revenue">
      {state.data.days.map((day) => (
        <RevenueRow key={day.date} day={day} />
      ))}
    </ul>
  )
}

function RevenueRow({ day }: { day: PosRevenueDay }) {
  return (
    <li className="advice">
      <div className="advice-head">
        <strong>{formatDay(day.date)}</strong>
        <span className="list-value">{formatCents(day.gross_cents)}</span>
      </div>
      <SyncStatus status={day.sync_status} label={day.sync_status_label} />
      <details className="advice-reasons">
        <summary>Details</summary>
        <dl className="details">
          <div>
            <dt>Omzet incl. btw</dt>
            <dd>{formatCents(day.gross_cents)}</dd>
          </div>
          <div>
            <dt>Omzet excl. btw</dt>
            <dd>{formatCents(day.net_cents)}</dd>
          </div>
          <div>
            <dt>Btw</dt>
            <dd>{formatCents(day.vat_cents)}</dd>
          </div>
          {day.vat_lines.map((line) => (
            <div key={line.rate}>
              <dt>{vatRate(line.rate)} btw (incl.)</dt>
              <dd>{formatCents(line.gross_cents)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </li>
  )
}
