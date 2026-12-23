import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { isApiError } from '../api/http'
import {
  subscriptionApi,
  type AddonsOverview,
  type ExtraUser,
  type FilterOption,
  type Invoice,
  type InvoicesPage,
  type Payment,
  type PaymentsPage,
  type StatusTone,
  type SubscriptionDetails,
  type UsageItem,
  isRoleAccess,
} from '../api/subscription'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { canShowPurchaseOptions } from '../native/purchaseLinks'
import { saveExport } from '../native/saveExport'
import { getPlatform } from '../platform'

type Load<T> = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: T }

type Notice = { tone: 'error' | 'success'; text: string }

/** Melding die het opzegscherm meegeeft na een geslaagde opzegging. */
export interface SubscriptionLocationState {
  notice?: string
}

const TONES: Record<StatusTone, string> = { paid: 'tone-green', failed: 'tone-red', pending: 'tone-orange', cancelled: 'tone-neutral', refunded: 'tone-neutral' }

/**
 * Mijn abonnement, zoals op de website: status en gegevens, verbruik, extra
 * capaciteit, de betalingsgeschiedenis en de facturen. Wijzigen en bijkopen
 * gaan via /abonnement/pakketten naar de website; op iOS en Android staan die
 * knoppen er niet (canShowPurchaseOptions). Een extra gebruiker stoppen en
 * opzeggen kunnen overal.
 */
export function SubscriptionPage() {
  const [load, setLoad] = useState<Load<SubscriptionDetails>>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const location = useLocation()
  const cancelledNotice = (location.state as SubscriptionLocationState | null)?.notice

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    subscriptionApi
      .get(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'Je abonnement kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  const header = (
    <div className="page-header">
      <h1>Mijn abonnement</h1>
    </div>
  )

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Abonnement laden…" />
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

  return (
    <main className="content">
      {header}
      {cancelledNotice && (
        <p className="alert alert-success" role="status">
          {cancelledNotice}
        </p>
      )}
      <DetailsCard subscription={data} />
      {!isRoleAccess(data) && <AddonsCard />}
      <PaymentsCard />
      <InvoicesCard />
    </main>
  )
}

function DetailsCard({ subscription: s }: { subscription: SubscriptionDetails }) {
  const roleAccess = isRoleAccess(s)
  const purchase = canShowPurchaseOptions() && !roleAccess
  const rows: Array<[string, string]> = [
    ['Huidig abonnement', s.plan_label || s.name || s.plan],
    ...(roleAccess ? ([['Toegang', s.source_label]] as Array<[string, string]>) : []),
    ['Status', s.status_label],
    ['Prijs per maand', s.amount_label],
    ['Gekozen abonnementsperiode', s.period_label],
    ['Startdatum', s.started_label],
    ['Minimale looptijd tot', s.minimum_ends_label],
    ['Volgende betaling', s.next_payment_label],
    ['Automatische verlenging', s.auto_renew_label],
  ]
  if (s.is_cancelled) rows.push(['Actief tot', s.active_until_label])
  if (s.mandate_status) rows.push(['Mandaatstatus', s.mandate_status_label])

  return (
    <section className="card" aria-labelledby="abonnement-title">
      <h2 id="abonnement-title">Abonnement</h2>
      <dl className="details">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || '-'}</dd>
          </div>
        ))}
      </dl>
      {roleAccess && (
        <p className="alert alert-info">Je hebt toegang via je rol bij Horecawaarheid. Je betaalt hier niets voor.</p>
      )}

      {s.usage.length > 0 && (
        <>
          <h3>Gebruik binnen je abonnement</h3>
          <p className="muted small">Actuele stand op basis van je huidige pakket en geregistreerde gebruik.</p>
          <ul className="stack usage-list">
            {s.usage.map((item) => (
              <UsageRow key={item.key} item={item} plan={s.plan} purchase={purchase} />
            ))}
          </ul>
        </>
      )}

      {(purchase || s.can_cancel) && (
        <div className="button-row">
          {purchase && (
            <Link className="button button-primary" to="/abonnement/pakketten">
              Wijzigen
            </Link>
          )}
          {s.can_cancel && (
            <Link className="button button-secondary" to="/abonnement/opzeggen">
              Opzeggen
            </Link>
          )}
        </div>
      )}
    </section>
  )
}

function UsageRow({ item, plan, purchase }: { item: UsageItem; plan: string; purchase: boolean }) {
  const max = Math.max(1, item.limit)
  const state = item.reached ? ' usage-reached' : item.warning ? ' usage-warning' : ''

  return (
    <li className={`usage-item${state}`}>
      <div className="list-row">
        <span>
          <strong>{item.label}</strong>
          {item.description && <small className="muted usage-description">{item.description}</small>}
        </span>
        <span className="list-value">{item.remaining_text}</span>
      </div>
      <div className="list-row small">
        <span>{item.usage_text}</span>
        <span>{item.unlimited ? 'Onbeperkt' : `${item.percentage}%`}</span>
      </div>
      {item.extra > 0 && <p className="muted small">Extra capaciteit actief: {item.extra}</p>}
      {!item.unlimited && (
        <div
          className="meter"
          role="progressbar"
          aria-label={item.label}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={Math.min(Math.max(0, item.used), max)}
        >
          <span style={{ width: `${Math.min(100, Math.max(0, item.percentage))}%` }} />
        </div>
      )}
      {item.warning && <p className="alert alert-warning small">Je hebt 80% of meer van deze pakketlimiet gebruikt.</p>}
      {/* Zoals de website: bijkopen niet bij Free, upgraden niet bij Pro. */}
      {item.reached && purchase && (
        <div className="button-row">
          {plan !== 'free' && (
            <Link className="button button-secondary button-small" to="/abonnement/pakketten#extra-capaciteit">
              Extra capaciteit kopen
            </Link>
          )}
          {plan !== 'pro' && (
            <Link className="button button-secondary button-small" to="/abonnement/pakketten">
              Upgrade abonnement
            </Link>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * Extra capaciteit: actief tegoed en extra gebruikers (overal), met
 * "Opzeggen" voor een extra gebruiker zoals op de website. Bijkopen alleen
 * in de browser en Tauri, via /abonnement/pakketten.
 */
function AddonsCard() {
  const [load, setLoad] = useState<Load<AddonsOverview>>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [confirm, setConfirm] = useState<ExtraUser | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const action = useRef<AbortController | null>(null)
  const purchase = canShowPurchaseOptions()

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    subscriptionApi
      .addons(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De extra capaciteit kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => () => action.current?.abort(), [])

  const stop = (user: ExtraUser) => {
    setConfirm(null)
    action.current?.abort()
    const controller = new AbortController()
    action.current = controller
    setBusyId(user.id)
    setNotice(null)

    subscriptionApi
      .cancelAddon(user.id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data: result.addons })
        setNotice({ tone: 'success', text: result.message })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        if (isApiError(err) && err.code === 'hw_addon_already_cancelled') {
          // Al gestopt, bijv. op de website (open vraag 16c): melding en de lijst opnieuw ophalen.
          setNotice({ tone: 'success', text: err.message })
          setReloadKey((k) => k + 1)
          return
        }
        setNotice({ tone: 'error', text: isApiError(err) ? err.message : 'De extra gebruiker kon niet worden opgezegd. Probeer het opnieuw.' })
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusyId(null)
      })
  }

  return (
    <section className="card" id="extra-capaciteit" aria-labelledby="extra-capaciteit-title">
      <h2 id="extra-capaciteit-title">Extra capaciteit</h2>
      {load.kind === 'loading' && <FullPageSpinner label="Extra capaciteit laden…" />}
      {load.kind === 'error' && (
        <>
          <p className="alert alert-error" role="alert">
            {load.message}
          </p>
          <button className="button button-secondary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </>
      )}
      {load.kind === 'ready' && (
        <>
          {notice && (
            <p className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
              {notice.text}
            </p>
          )}
          {load.data.credits.length === 0 && load.data.extra_users.length === 0 ? (
            <p className="muted">Geen extra capaciteit actief.</p>
          ) : (
            <ul className="list">
              {load.data.credits.map((credit) => (
                <li key={`credit-${credit.id}`} className="list-row">
                  <strong>{credit.label}</strong>
                  <span>{credit.text}</span>
                </li>
              ))}
              {load.data.extra_users.map((user) => (
                <li key={`user-${user.id}`} className="list-row">
                  <span>
                    <strong>Extra gebruiker</strong>
                    <small className="muted usage-description">{user.text}</small>
                  </span>
                  {user.can_cancel && (
                    <button className="button button-secondary button-small" type="button" disabled={busyId !== null} onClick={() => setConfirm(user)}>
                      {busyId === user.id ? 'Bezig…' : 'Opzeggen'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {purchase && (
            <Link className="button button-secondary" to="/abonnement/pakketten#extra-capaciteit">
              Extra capaciteit bijkopen
            </Link>
          )}
        </>
      )}
      {confirm && <ConfirmStopDialog user={confirm} onConfirm={() => stop(confirm)} onCancel={() => setConfirm(null)} />}
    </section>
  )
}

function ConfirmStopDialog({ user, onConfirm, onCancel }: { user: ExtraUser; onConfirm: () => void; onCancel: () => void }) {
  const keepButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    keepButton.current?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onCancel()
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="stop-user-title" aria-describedby="stop-user-text">
        <h2 id="stop-user-title">Extra gebruiker opzeggen?</h2>
        <p id="stop-user-text">
          De extra gebruiker wordt niet meer verlengd en blijft beschikbaar tot het einde van de betaalde maand
          {user.active_until_label ? ` (${user.active_until_label})` : ''}.
        </p>
        <div className="stack">
          <button ref={keepButton} className="button button-secondary" type="button" onClick={onCancel}>
            Behouden
          </button>
          <button className="button button-danger" type="button" onClick={onConfirm}>
            Opzeggen
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Een gepagineerde lijst met filters (betalingen of facturen). Een nieuw
 * verzoek breekt het vorige af; na een 401 blijft de lijst leeg. De
 * filteropties van de laatst geladen pagina blijven staan tijdens het laden.
 */
function usePaged<T extends { filters: O }, O, F extends Record<string, string>>(
  fetchPage: (page: number, filters: F, signal: AbortSignal) => Promise<T>,
  initial: F,
  emptyOptions: O,
  fallback: string,
) {
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState<F>(initial)
  const [reloadKey, setReloadKey] = useState(0)
  const [load, setLoad] = useState<Load<T>>({ kind: 'loading' })
  const [options, setOptions] = useState<O>(emptyOptions)
  const fetchRef = useRef(fetchPage)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    fetchRef
      .current(page, filters, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setOptions(data.filters)
        setLoad({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : fallback })
      })

    return () => controller.abort()
  }, [page, filters, reloadKey, fallback])

  return {
    load,
    filters,
    options,
    setFilter: (key: keyof F, value: string) => {
      setFilters((current) => ({ ...current, [key]: value }))
      setPage(1)
    },
    setPage,
    retry: () => setReloadKey((k) => k + 1),
  }
}

function HistoryCard<T extends { items: unknown[]; page: number; total_pages: number }>({
  id,
  title,
  filters,
  load,
  retry,
  onPage,
  emptyText,
  loadingText,
  children,
}: {
  id: string
  title: string
  filters: ReactNode
  load: Load<T>
  retry: () => void
  onPage: (page: number) => void
  emptyText: string
  loadingText: string
  children: (data: T) => ReactNode
}) {
  return (
    <section className="card" id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <div className="history-filters">{filters}</div>
      {load.kind === 'loading' && <FullPageSpinner label={loadingText} />}
      {load.kind === 'error' && (
        <>
          <p className="alert alert-error" role="alert">
            {load.message}
          </p>
          <button className="button button-secondary" type="button" onClick={retry}>
            Opnieuw proberen
          </button>
        </>
      )}
      {load.kind === 'ready' &&
        (load.data.items.length === 0 ? (
          <p className="muted">{emptyText}</p>
        ) : (
          <>
            {children(load.data)}
            <Pagination label={`Pagina's ${title.toLowerCase()}`} page={load.data.page} totalPages={load.data.total_pages} onPage={onPage} />
          </>
        ))}
    </section>
  )
}

function FilterSelect({ name, label, allLabel, value, options, onChange }: { name: string; label: string; allLabel: string; value: string; options: FilterOption[]; onChange: (value: string) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select name={name} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function Pagination({ label, page, totalPages, onPage }: { label: string; page: number; totalPages: number; onPage: (page: number) => void }) {
  if (totalPages <= 1) return null

  return (
    <nav className="pagination" aria-label={label}>
      <button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Vorige
      </button>
      <span>
        Pagina {page} van {totalPages}
      </span>
      <button className="button button-secondary" type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Volgende
      </button>
    </nav>
  )
}

function StatusBadge({ tone, label }: { tone: StatusTone; label: string }) {
  return <span className={`badge ${TONES[tone] ?? 'tone-orange'}`}>{label}</span>
}

function PaymentsCard() {
  const paged = usePaged(
    (page, filters, signal) => subscriptionApi.payments(page, filters, signal),
    { status: '', plan: '' },
    { statuses: [], plans: [] } as PaymentsPage['filters'],
    'De betalingen konden niet geladen worden.',
  )
  const { options } = paged

  return (
    <HistoryCard
      id="betalingen"
      title="Betalingsgeschiedenis"
      load={paged.load}
      retry={paged.retry}
      onPage={paged.setPage}
      loadingText="Betalingen laden…"
      emptyText="Nog geen betalingen gevonden."
      filters={
        <>
          <FilterSelect
            name="payments_status"
            label="Status"
            allLabel="Alle statussen"
            value={paged.filters.status}
            options={options.statuses}
            onChange={(value) => paged.setFilter('status', value)}
          />
          <FilterSelect
            name="payments_plan"
            label="Abonnement"
            allLabel="Alle abonnementen"
            value={paged.filters.plan}
            options={options.plans}
            onChange={(value) => paged.setFilter('plan', value)}
          />
        </>
      }
    >
      {(data) => (
        <ul className="list">
          {data.items.map((payment) => (
            <PaymentRow key={payment.id} payment={payment} />
          ))}
        </ul>
      )}
    </HistoryCard>
  )
}

function PaymentRow({ payment }: { payment: Payment }) {
  return (
    <li className="history-row">
      <div className="list-row">
        <span>
          <strong>{payment.plan_name || payment.plan}</strong>
          <small className="muted">{payment.date_label}</small>
        </span>
        <span className="list-value">{payment.amount_label}</span>
      </div>
      <div className="list-row small">
        <StatusBadge tone={payment.status_tone} label={payment.status_label} />
        {payment.discount_label && payment.discount_label !== '-' && <span className="muted">Korting: {payment.discount_label}</span>}
      </div>
      {payment.reference && <small className="muted">Referentie: {payment.reference}</small>}
    </li>
  )
}

function InvoicesCard() {
  const paged = usePaged(
    (page, filters, signal) => subscriptionApi.invoices(page, filters, signal),
    { status: '' },
    { statuses: [] } as InvoicesPage['filters'],
    'De facturen konden niet geladen worden.',
  )
  const { options } = paged
  const [busyId, setBusyId] = useState<number | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const action = useRef<AbortController | null>(null)
  const platform = getPlatform()
  const shares = platform === 'capacitor-ios' || platform === 'capacitor-android'

  useEffect(() => () => action.current?.abort(), [])

  const download = (invoice: Invoice) => {
    action.current?.abort()
    const controller = new AbortController()
    action.current = controller
    setBusyId(invoice.id)
    setNotice(null)

    subscriptionApi
      .invoicePdf(invoice, controller.signal)
      .then(async (file) => {
        if (controller.signal.aborted) return
        const result = await saveExport(file)
        if (controller.signal.aborted) return
        if (result === 'saved') setNotice({ tone: 'success', text: `Opgeslagen: ${file.filename}` })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setNotice({ tone: 'error', text: isApiError(err) ? err.message : 'De factuur kon niet worden opgeslagen.' })
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusyId(null)
      })
  }

  return (
    <HistoryCard
      id="facturen"
      title="Facturen"
      load={paged.load}
      retry={paged.retry}
      onPage={paged.setPage}
      loadingText="Facturen laden…"
      emptyText="Nog geen facturen gevonden."
      filters={
        <FilterSelect
          name="invoices_status"
          label="Status"
          allLabel="Alle statussen"
          value={paged.filters.status}
          options={options.statuses}
          onChange={(value) => paged.setFilter('status', value)}
        />
      }
    >
      {(data) => (
          <>
            {notice && (
              <p className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
                {notice.text}
              </p>
            )}
            <ul className="list">
              {data.items.map((invoice) => (
                <li key={invoice.id} className="history-row">
                  <div className="list-row">
                    <span>
                      <strong>{invoice.invoice_number}</strong>
                      <small className="muted">
                        {invoice.date_label} · {invoice.period_label}
                      </small>
                    </span>
                    <span className="list-value">{invoice.amount_label}</span>
                  </div>
                  <div className="list-row small">
                    <StatusBadge tone={invoice.status_tone} label={invoice.status_label} />
                    <button
                      className="button button-secondary button-small"
                      type="button"
                      disabled={busyId !== null}
                      aria-label={`${shares ? 'Deel' : 'Download'} factuur ${invoice.invoice_number}`}
                      onClick={() => download(invoice)}
                    >
                      {busyId === invoice.id ? 'Bezig…' : shares ? 'Delen' : 'PDF'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
      )}
    </HistoryCard>
  )
}
