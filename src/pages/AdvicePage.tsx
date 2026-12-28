import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ADVICE_PERIODS, adviceApi, type AdviceOverview, type AdvicePeriod } from '../api/advice'
import { isApiError } from '../api/http'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { formatEuro, formatPercent } from '../lib/format'
import { useReloadOnFinancialChange } from '../lib/costsStore'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: AdviceOverview }

const PERIOD_LABELS: Record<AdvicePeriod, string> = { latest: 'Nieuwste invoer', week: 'Week', month: 'Maand' }

function toneClass(tone: string): string {
  return ['green', 'orange', 'red'].includes(tone) ? `tone-${tone}` : 'tone-neutral'
}

/** Adviezen op basis van de nieuwste invoer, de week of de maand daarvan (zoals de adviespagina). */
export function AdvicePage() {
  const [period, setPeriod] = useState<AdvicePeriod>('latest')
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  // Kostenposten gewijzigd: opnieuw laden.
  useReloadOnFinancialChange(setReloadKey)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    adviceApi
      .overview(period, controller.signal)
      .then((data) => {
        // Een antwoord voor een vorige periode negeren.
        if (!controller.signal.aborted) setLoad({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De adviezen konden niet geladen worden.' })
      })

    return () => controller.abort()
  }, [period, reloadKey])

  return (
    <main className="content">
      <div className="page-header">
        <h1>Adviezen</h1>
      </div>

      <div className="segmented" role="radiogroup" aria-label="Periode">
        {ADVICE_PERIODS.map((key) => (
          <button key={key} type="button" role="radio" aria-checked={period === key} className={period === key ? 'active' : ''} onClick={() => setPeriod(key)}>
            {PERIOD_LABELS[key]}
          </button>
        ))}
      </div>

      {load.kind === 'loading' && <FullPageSpinner label="Adviezen laden…" />}

      {load.kind === 'error' && (
        <section className="card">
          <p className="alert alert-error" role="alert">
            {load.message}
          </p>
          <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      )}

      {load.kind === 'ready' && !load.data.has_data && (
        <section className="card">
          <h2>Nog geen adviezen</h2>
          <p className="muted">Adviezen worden berekend uit je financiële invoer. Voer eerst je omzet in.</p>
          <div className="button-row">
            <Link className="button button-primary" to="/invoer">
              Omzet invoeren
            </Link>
          </div>
        </section>
      )}

      {load.kind === 'ready' && load.data.has_data && <AdviceContent data={load.data} />}
    </main>
  )
}

function AdviceContent({ data }: { data: AdviceOverview }) {
  const { summary, figures, percentages } = data

  return (
    <>
      <section className="card" aria-label="Samenvatting">
        <p className="list-sub">{data.period_label}</p>
        <div className="contract-score">
          {summary.score !== null && (
            <span className="score tone-neutral" aria-label={`Gezondheidsscore ${summary.score} van 100`}>
              {summary.score}
            </span>
          )}
          <div className="stack-tight">
            <strong>{summary.score_note}</strong>
            <span className="muted small">Grootste aandachtspunt: {summary.focus}</span>
            <span className="muted small">
              {summary.warning_count === 1 ? '1 waarschuwing' : `${summary.warning_count} waarschuwingen`} ·{' '}
              {summary.positive_count === 1 ? '1 positief signaal' : `${summary.positive_count} positieve signalen`}
            </span>
          </div>
        </div>
      </section>

      {data.advices.length > 0 && (
        <section className="card">
          <h2>Adviezen</h2>
          <ul className="stack">
            {data.advices.map((advice, index) => (
              <li key={index} className="advice">
                <div className="advice-head">
                  <strong>{advice.title}</strong>
                  <span className={`badge ${toneClass(advice.tone)}`}>{advice.badge}</span>
                </div>
                <p>{advice.text}</p>
                {advice.metric && <p className="muted small">{advice.metric}</p>}
                {advice.reasons.length > 0 && (
                  <details className="advice-reasons">
                    <summary>Waarom krijg ik dit advies?</summary>
                    <ul>
                      {advice.reasons.map((reason, i) => (
                        <li key={i}>{reason}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.priorities.length > 0 && (
        <section className="card">
          <h2>Prioriteiten</h2>
          <ol className="list">
            {data.priorities.map((item, index) => (
              <li key={index} className="list-row priority-row">
                <span>
                  <strong>{item.title}</strong>
                  <span className="list-sub">{item.text}</span>
                </span>
                <span className={`badge ${toneClass(item.tone)}`}>{item.label}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {figures && (
        <section className="card">
          <h2>Cijfers</h2>
          <ul className="list">
            <li className="list-row">
              <span>Omzet (excl. btw)</span>
              <span className="list-value">{formatEuro(figures.omzet)}</span>
            </li>
            <li className="list-row">
              <span>Totale kosten</span>
              <span className="list-value">{formatEuro(figures.totale_kosten)}</span>
            </li>
            <li className="list-row">
              <span>Nettowinst</span>
              <span className="list-value">{formatEuro(figures.nettowinst)}</span>
            </li>
            {percentages && (
              <li className="list-row">
                <span>Winstmarge</span>
                <span className="list-value">{formatPercent(percentages.winstmarge)}</span>
              </li>
            )}
          </ul>
        </section>
      )}
    </>
  )
}
