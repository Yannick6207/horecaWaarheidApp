import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { isApiError } from '../api/http'
import { api } from '../api/client'
import type { DashboardResponse, MeResponse, Subscription, Tone } from '../api/types'
import { useAuth } from '../auth/authContext'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { formatDate, formatEuro, formatPercent } from '../lib/format'
import { useReloadOnFinancialChange } from '../lib/costsStore'

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; me: MeResponse; dashboard: DashboardResponse }

const FIGURE_LABELS: Array<[keyof DashboardResponse['figures'], string]> = [
  ['omzet', 'Omzet'],
  ['inkoopkosten', 'Inkoopkosten'],
  ['personeelskosten', 'Personeelskosten'],
  ['huurkosten', 'Huurkosten'],
  ['overige_kosten', 'Overige kosten'],
  ['totale_kosten', 'Totale kosten'],
  ['brutowinst', 'Brutowinst'],
  ['nettowinst', 'Nettowinst'],
]

const PERCENTAGE_LABELS: Array<[keyof DashboardResponse['percentages'], string]> = [
  ['winstmarge', 'Winstmarge'],
  ['inkoopkosten', 'Inkoopkosten'],
  ['personeelskosten', 'Personeelskosten'],
  ['huurkosten', 'Huurkosten'],
]

function toneClass(tone: Tone): string {
  return ['green', 'orange', 'red'].includes(tone) ? `tone-${tone}` : 'tone-neutral'
}

export function DashboardPage() {
  const { setUser } = useAuth()
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [entryId, setEntryId] = useState<number | undefined>(undefined)
  const [reloadKey, setReloadKey] = useState(0)
  // Kostenposten gewijzigd: opnieuw laden.
  useReloadOnFinancialChange(setReloadKey)

  useEffect(() => {
    const controller = new AbortController()
    setState((prev) => (prev.kind === 'ready' ? prev : { kind: 'loading' }))

    // Tegelijk ophalen: lopen beide op een 401, dan doet de API-laag één refresh.
    Promise.all([api.me(controller.signal), api.dashboard(entryId, controller.signal)])
      .then(([me, dashboard]) => {
        setUser(me)
        setState({ kind: 'ready', me, dashboard })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        // Sessie verlopen: AuthContext stuurt al naar /login.
        if (isApiError(err) && err.status === 401) return
        setState({
          kind: 'error',
          message: isApiError(err) ? err.message : 'Het dashboard kon niet geladen worden.',
        })
      })

    return () => controller.abort()
  }, [entryId, reloadKey, setUser])

  return (
    <main className="content">
      {state.kind === 'loading' && <FullPageSpinner label="Dashboard laden…" />}

      {state.kind === 'error' && (
        <section className="card">
          <p className="alert alert-error" role="alert">
            {state.message}
          </p>
          <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      )}

      {state.kind === 'ready' && (
        <Dashboard
          data={state.dashboard}
          me={state.me}
          onSelectEntry={(id) => setEntryId(id)}
        />
      )}

      <footer className="account-footer">
        <Link to="/account-verwijderen">Account verwijderen</Link>
      </footer>
    </main>
  )
}

function Dashboard({
  data,
  me,
  onSelectEntry,
}: {
  data: DashboardResponse
  me: MeResponse
  onSelectEntry: (id: number) => void
}) {
  return (
    <>
      <div className="page-header">
        <h1>Dashboard</h1>
        {data.has_data && data.period.week_key && <p className="muted">Week {data.period.week_key}</p>}
      </div>

      {data.entries.length > 1 && (
        <label className="field field-inline">
          <span>Periode</span>
          <select value={data.selected_entry_id} onChange={(e) => onSelectEntry(Number(e.target.value))}>
            {data.entries.map((entry) => (
              <option key={entry.id} value={entry.id}>
                Week {entry.week_key || '–'} · {formatDate(entry.created_at)}
              </option>
            ))}
          </select>
        </label>
      )}

      {!data.has_data ? (
        <section className="card">
          <h2>Nog geen cijfers</h2>
          <p className="muted">Je hebt nog geen financiële gegevens ingevoerd. Voer je omzet en kosten in om hier je overzicht te zien.</p>
          <Link className="button button-primary" to="/invoer">
            Cijfers invoeren
          </Link>
        </section>
      ) : (
        <>
          <section className="card">
            <h2>Cijfers</h2>
            <dl className="figures">
              {FIGURE_LABELS.map(([key, label]) => (
                <div
                  key={key}
                  className={`figure${key === 'nettowinst' ? ' figure-highlight' : ''}${
                    key === 'nettowinst' && data.figures.nettowinst < 0 ? ' negative' : ''
                  }`}
                >
                  <dt>{label}</dt>
                  <dd>{formatEuro(data.figures[key])}</dd>
                </div>
              ))}
            </dl>
            <div className="button-row">
              <Link className="button button-secondary" to="/rapporten">
                Rapporten en trends
              </Link>
            </div>
          </section>

          <section className="card">
            <h2>Percentages van de omzet</h2>
            <dl className="figures figures-compact">
              {PERCENTAGE_LABELS.map(([key, label]) => (
                <div key={key} className="figure">
                  <dt>{label}</dt>
                  <dd>{formatPercent(data.percentages[key])}</dd>
                </div>
              ))}
            </dl>
          </section>

          {data.kpis.length > 0 && (
            <section className="card">
              <h2>KPI's</h2>
              <ul className="list">
                {data.kpis.map((kpi) => (
                  <li key={kpi.key} className="list-row">
                    <span>{kpi.label}</span>
                    <span className="list-value">
                      {formatPercent(kpi.value)}
                      <span className={`badge ${toneClass(kpi.tone)}`}>{kpi.status}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.warnings.length > 0 && (
            <section className="card">
              <h2>Signalen</h2>
              <ul className="stack">
                {data.warnings.map((warning, index) => (
                  <li key={index} className={`signal ${toneClass(warning.tone)}`}>
                    <strong>{warning.title}</strong>
                    <p>{warning.message}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.trends.length > 0 && (
            <section className="card">
              <h2>Trends{data.period.compare_label ? ` ${data.period.compare_label}` : ''}</h2>
              <ul className="list">
                {data.trends.map((trend, index) => (
                  <li key={index} className="list-row">
                    <span>{trend.label}</span>
                    <span className={`badge ${toneClass(trend.tone)}`}>
                      {trend.value === null ? '–' : `${trend.value > 0 ? '+' : ''}${formatPercent(trend.value)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.advices.length > 0 && (
            <section className="card">
              <h2>Adviezen</h2>
              <ul className="stack">
                {data.advices.map((advice, index) => (
                  <li key={index} className="advice">
                    <div className="advice-head">
                      <strong>{advice.title}</strong>
                      {advice.priority && <span className="badge tone-neutral">Prioriteit: {advice.priority}</span>}
                    </div>
                    <p>{advice.explanation}</p>
                    {advice.basis && <p className="muted small">{advice.basis}</p>}
                    {advice.action && (
                      <p className="small">
                        <strong>Actie:</strong> {advice.action}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              <div className="button-row">
                <Link className="button button-secondary" to="/adviezen">
                  Alle adviezen
                </Link>
              </div>
            </section>
          )}
        </>
      )}

      <section className="card">
        <h2>Account</h2>
        <dl className="details">
          <div>
            <dt>Naam</dt>
            <dd>{me.display_name}</dd>
          </div>
          <div>
            <dt>E-mail</dt>
            <dd>{me.email}</dd>
          </div>
          <div>
            <dt>Tweestapsverificatie</dt>
            <dd>{me.two_factor_enabled ? 'Aan' : 'Uit'}</dd>
          </div>
          <div>
            <dt>Contracten</dt>
            <dd>{data.contract_count}</dd>
          </div>
        </dl>
        <div className="button-row">
          <Link className="button button-secondary" to="/profiel">
            Bedrijfsprofiel
          </Link>
          <Link className="button button-secondary" to="/instellingen">
            Instellingen
          </Link>
        </div>
      </section>

      {(me.subscription ?? data.subscription) && <SubscriptionCard subscription={(me.subscription ?? data.subscription)!} />}
    </>
  )
}

function SubscriptionCard({ subscription }: { subscription: Subscription }) {
  const usage: Array<[string, { used: number; limit: number }]> = [
    ['Contractanalyses', subscription.usage.contract_analyses],
    ['Opgeslagen analyses', subscription.usage.stored_analyses],
    ['AI-chat', subscription.usage.ai_chat],
  ]

  return (
    <section className="card">
      <h2>Abonnement</h2>
      <p>
        <strong>{subscription.name || subscription.plan}</strong>{' '}
        {subscription.status && <span className="badge tone-neutral">{subscription.status}</span>}
      </p>
      <ul className="stack">
        {usage.map(([label, counter]) => {
          // limit 0 of lager behandelen we als "geen limiet bekend"
          const pct = counter.limit > 0 ? Math.min(100, (counter.used / counter.limit) * 100) : 0
          return (
            <li key={label}>
              <div className="list-row">
                <span>{label}</span>
                <span className="list-value">
                  {counter.used}
                  {counter.limit > 0 ? ` / ${counter.limit}` : ''}
                </span>
              </div>
              {counter.limit > 0 && (
                <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={counter.limit} aria-valuenow={counter.used}>
                  <span style={{ width: `${pct}%` }} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <div className="button-row">
        <Link className="button button-secondary" to="/abonnement">
          Mijn abonnement
        </Link>
      </div>
    </section>
  )
}
