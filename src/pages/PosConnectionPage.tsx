import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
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
/** Wachttijd na het wijzigen van een datum voordat de lijst de nieuwe periode laadt. */
const PERIOD_DEBOUNCE_MS = 400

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
  const routeLocation = useLocation()
  const routeState = routeLocation.state as unknown
  const navigate = useNavigate()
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

  // Eén periode voor tonen én ophalen: standaard de 7 dagen t/m gisteren.
  const [periodFrom, setPeriodFrom] = useState(shiftDay(yesterday, -6))
  const [periodTo, setPeriodTo] = useState(yesterday)
  const [revenuePeriod, setRevenuePeriod] = useState({ from: shiftDay(yesterday, -6), to: yesterday })
  const [importResult, setImportResult] = useState<PosImportResult | null>(null)
  // Fout bij het ophalen: in de sectie Omzet zelf, niet bovenaan buiten beeld.
  const [importError, setImportError] = useState<string | null>(null)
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

  // De lijst volgt de gekozen periode (zonder knop): na een korte pauze, zodat
  // het intypen van een datum niet bij elke cijfer een verzoek geeft.
  useEffect(() => {
    if (revenuePeriod.from === periodFrom && revenuePeriod.to === periodTo) return
    const days = periodDays(periodFrom, periodTo)
    if (days === 0 || days > MAX_REVENUE_DAYS || periodTo > today) return
    const timer = setTimeout(() => {
      setImportResult(null)
      setImportError(null)
      setRevenuePeriod({ from: periodFrom, to: periodTo })
    }, PERIOD_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [periodFrom, periodTo, today, revenuePeriod.from, revenuePeriod.to])

  useEffect(() => () => action.current?.abort(), [])

  // De melding uit de navigate-state is al overgenomen; wis de state, zodat
  // verversen of terugkeren naar deze pagina hem niet opnieuw toont.
  useEffect(() => {
    if (noticeFromState(routeState)) {
      navigate({ pathname: routeLocation.pathname, search: routeLocation.search, hash: routeLocation.hash }, { replace: true, state: null })
    }
  }, [routeState, routeLocation.pathname, routeLocation.search, routeLocation.hash, navigate])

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

  const days = periodDays(periodFrom, periodTo)
  const periodInvalid = days === 0 || days > MAX_REVENUE_DAYS || periodTo > today
  const importTooLong = !periodInvalid && days > MAX_IMPORT_DAYS
  const includesToday = !periodInvalid && periodTo === today

  // Enter in een datumveld: de periode meteen tonen (anders na de pauze).
  const applyPeriod = (event: FormEvent) => {
    event.preventDefault()
    if (periodInvalid || (revenuePeriod.from === periodFrom && revenuePeriod.to === periodTo)) return
    setImportResult(null)
    setImportError(null)
    setRevenuePeriod({ from: periodFrom, to: periodTo })
  }

  const runImport = () => {
    if (periodInvalid || importTooLong) return
    const period = { from: periodFrom, to: periodTo }
    const controller = start('import')
    setImportResult(null)
    setImportError(null)
    posApi
      .importRevenue(connection.id, period, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setConnection(result.connection)
        setImportResult(result)
        setRevenuePeriod(period) // nieuw object: de lijst van deze periode wordt opnieuw geladen
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setImportError(posErrorText(err, 'De omzet kon niet worden opgehaald.'))
        setRevenuePeriod(period) // toon wat er al is opgehaald voor deze periode
      })
      .finally(() => finish(controller))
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

      <section className="card">
        <h2>Omzet</h2>
        <form className="form" onSubmit={applyPeriod} noValidate>
          <p className="muted small">
            {usable && active
              ? `Kies een periode: de opgehaalde omzet staat eronder. Met Omzet ophalen haal je die periode (hoogstens ${MAX_IMPORT_DAYS} dagen) opnieuw op bij de kassa. Dagen die je zelf hebt ingevoerd, blijven ongewijzigd.`
              : 'Kies een periode: de opgehaalde omzet staat eronder.'}
          </p>
          <div className="form-grid">
            <label className="field" htmlFor="pos-period-from">
              <span>Van</span>
              <input id="pos-period-from" type="date" max={today} value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} />
            </label>
            <label className="field" htmlFor="pos-period-to">
              <span>Tot en met</span>
              <input id="pos-period-to" type="date" max={today} value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} />
            </label>
          </div>
          {periodInvalid && <FieldError message={`Kies een periode van 1 tot ${MAX_REVENUE_DAYS} dagen, niet in de toekomst.`} />}
          {usable && active && importTooLong && <p className="muted small">Ophalen kan voor hoogstens {MAX_IMPORT_DAYS} dagen tegelijk. Kies een kortere periode om omzet op te halen.</p>}
          {usable && active && includesToday && <p className="muted small">Vandaag is nog niet voorbij: de omzet van vandaag is nog niet volledig.</p>}
          {usable && active && (
            <div className="button-row">
              <button className="button button-primary" type="button" onClick={runImport} disabled={busy === 'import' || periodInvalid || importTooLong}>
                {busy === 'import' ? 'Omzet ophalen…' : 'Omzet ophalen'}
              </button>
            </div>
          )}
          {usable && !active && <p className="muted small">Deze koppeling staat uit. Zet hem aan in het overzicht om omzet op te halen.</p>}
        </form>
        {importResult && <ImportNotice result={importResult} />}
        {importError && (
          <p className="alert alert-error pos-import-result" role="alert">
            {importError}
          </p>
        )}
        <p className="muted small">
          {formatDay(revenuePeriod.from)} t/m {formatDay(revenuePeriod.to)}
        </p>
        <RevenueList state={revenue} onRetry={() => setRevenueKey((k) => k + 1)} />
      </section>
    </main>
  )
}

/** Korte melding na het ophalen; de syncstatus per dag staat in de lijst eronder. */
function ImportNotice({ result }: { result: PosImportResult }) {
  const count = `${result.imported} ${result.imported === 1 ? 'dag' : 'dagen'} opgehaald`
  const failedDay = result.days.find((day) => !day.ok)
  return (
    <p className={`alert ${result.ok ? 'alert-success' : 'alert-error'} pos-import-result`} role={result.ok ? 'status' : 'alert'}>
      {result.ok
        ? `${count}.`
        : `${count}; gestopt bij ${failedDay ? formatDay(failedDay.date) : 'een dag'}: ${failedDay?.error?.message ?? 'onbekende fout'}`}
    </p>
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
