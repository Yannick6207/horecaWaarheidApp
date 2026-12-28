import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { isApiError } from '../api/http'
import { REPORT_PERIODS, reportsApi, type ReportKpi, type ReportPeriod, type ReportPeriodOption, type ReportsOverview } from '../api/reports'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { ReportChart } from '../components/ReportChart'
import { formatEuro, formatPercent } from '../lib/format'
import { useReloadOnFinancialChange } from '../lib/costsStore'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: ReportsOverview }

const PERIOD_LABELS: Record<ReportPeriod, string> = { week: 'Week', month: 'Maand', quarter: 'Kwartaal', year: 'Jaar' }

function trendClass(tone: string): string {
  return tone === 'positive' ? 'tone-green' : tone === 'negative' ? 'tone-red' : 'tone-neutral'
}

function insightClass(tone: string): string {
  return ['green', 'orange', 'red'].includes(tone) ? `tone-${tone}` : 'tone-neutral'
}

function kpiValue(kpi: ReportKpi): string {
  if (kpi.value === null) return 'Niet beschikbaar'
  if (kpi.format === 'money') return formatEuro(kpi.value)
  if (kpi.format === 'signed_percent') return `${kpi.value >= 0 ? '+' : ''}${formatPercent(kpi.value)}`
  return formatPercent(kpi.value)
}

/** Rapporten per week, maand, kwartaal of jaar (zoals de rapportpagina op de website). */
export function ReportsPage() {
  const [period, setPeriod] = useState<ReportPeriod>('month')
  // null = de nieuwste keuze; de server zegt in `anchor` welke is gebruikt.
  const [anchor, setAnchor] = useState<string | null>(null)
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  // Kostenposten gewijzigd: opnieuw laden.
  useReloadOnFinancialChange(setReloadKey)
  // De keuzes blijven staan terwijl een andere periode laadt.
  const [options, setOptions] = useState<ReportPeriodOption[]>([])

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    reportsApi
      .overview(period, anchor, controller.signal)
      .then((data) => {
        // Een antwoord voor een vorige keuze negeren.
        if (controller.signal.aborted) return
        setOptions(data.periods)
        setLoad({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'Het rapport kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [period, anchor, reloadKey])

  const choosePeriod = (key: ReportPeriod) => {
    setPeriod(key)
    setAnchor(null)
  }

  // Nieuwste eerst in de keuzelijst; de website toont de oudste eerst.
  const anchors = [...(options.find((option) => option.key === period)?.anchors ?? [])].reverse()
  const selectedAnchor = anchor ?? (load.kind === 'ready' && load.data.period === period ? load.data.anchor : anchors[0]?.key ?? '')
  const selectedLabel = anchors.find((option) => option.key === selectedAnchor)?.label ?? ''
  // De export gaat over de gekozen periode, zoals de exportknoppen op de website.
  const exportState = selectedAnchor && selectedLabel ? { period, anchor: selectedAnchor, label: selectedLabel } : undefined

  return (
    <main className="content">
      <div className="page-header">
        <h1>Rapporten</h1>
        <Link className="button button-secondary" to="/rapporten/export" state={exportState}>
          Exporteren
        </Link>
      </div>

      <div className="segmented" role="radiogroup" aria-label="Periode">
        {REPORT_PERIODS.map((key) => (
          <button key={key} type="button" role="radio" aria-checked={period === key} className={period === key ? 'active' : ''} onClick={() => choosePeriod(key)}>
            {PERIOD_LABELS[key]}
          </button>
        ))}
      </div>

      {anchors.length > 0 && (
        <label className="field field-inline">
          <span>{PERIOD_LABELS[period]} kiezen</span>
          <select value={selectedAnchor} onChange={(e) => setAnchor(e.target.value)}>
            {anchors.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {load.kind === 'loading' && <FullPageSpinner label="Rapport laden…" />}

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
          <h2>Geen cijfers in deze periode</h2>
          <p className="muted">Rapporten worden berekend uit je financiële invoer. Kies een andere periode of voer je omzet en kosten in.</p>
          <div className="button-row">
            <Link className="button button-primary" to="/invoer">
              Cijfers invoeren
            </Link>
          </div>
        </section>
      )}

      {load.kind === 'ready' && load.data.has_data && <ReportContent data={load.data} />}
    </main>
  )
}

function ReportContent({ data }: { data: ReportsOverview }) {
  const { comparison } = data

  return (
    <>
      <section className="card" aria-label="Kerncijfers">
        <dl className="figures report-kpis">
          {data.kpis.map((kpi) => (
            <div key={kpi.key} className="figure">
              <dt>{kpi.label}</dt>
              <dd>{kpiValue(kpi)}</dd>
              <span className={`badge ${trendClass(kpi.trend.tone)}`}>
                {kpi.trend.value === null ? kpi.trend.label : `${kpi.trend.label} t.o.v. ${comparison.label}`}
              </span>
            </div>
          ))}
        </dl>
      </section>

      <section className="card">
        <h2>Omzet en nettowinst</h2>
        <p className="muted small">Laatste {data.context.chart}.</p>
        <ReportChart rows={data.rows} />
      </section>

      {data.insights.length > 0 && (
        <section className="card">
          <h2>Analyse</h2>
          <ul className="stack">
            {data.insights.map((insight) => (
              <li key={insight.key} className={`signal report-insight ${insightClass(insight.tone)}`}>
                <span className="muted small">{insight.label}</span>
                <strong>{insight.title}</strong>
                <p>{insight.text}</p>
                <details className="advice-reasons">
                  <summary>Toelichting</summary>
                  <p>{insight.details}</p>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>{data.context.table}</h2>
        <div className="table-scroll">
          <table className="report-table">
            <thead>
              <tr>
                <th scope="col">Periode</th>
                <th scope="col">Omzet</th>
                <th scope="col">Nettowinst</th>
                <th scope="col">Marge</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  <td>{formatEuro(row.omzet)}</td>
                  <td>{formatEuro(row.nettowinst)}</td>
                  <td>{formatPercent(row.winstmarge)}</td>
                  <td>{row.has_data ? row.status : <span className="muted">Geen invoer</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.generated_at_label && <p className="muted small">Laatst bijgewerkt: {data.generated_at_label}</p>}
      </section>
    </>
  )
}
