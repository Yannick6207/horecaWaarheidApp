import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { contractsApi, type ContractSummary, type ContractsList, type ExampleContract } from '../api/contracts'
import { isApiError } from '../api/http'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { analysisStatusLabel, endDateLabel, expiryText, riskLabel, riskTone, statusTone } from '../lib/contracts'
import { UpgradeLink } from '../components/UpgradeLink'
import { CONTRACT_LIMIT_HINT, withPlanHint } from '../native/purchaseLinks'
import { formatCents } from '../lib/format'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: ContractsList }

/** Wordt meegegeven door ContractDetailPage na verwijderen. */
export interface ContractsLocationState {
  notice?: string
}

export function ContractsPage() {
  const location = useLocation()
  const notice = (location.state as ContractsLocationState | null)?.notice
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    contractsApi
      .list(controller.signal)
      .then((data) => setLoad({ kind: 'ready', data }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De contracten konden niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  return (
    <main className="content">
      <div className="page-header">
        <h1>Contracten</h1>
        {load.kind === 'ready' && !load.data.limit_notice && (
          <Link className="button button-primary" to="/contracten/nieuw">
            Contract uploaden
          </Link>
        )}
      </div>

      {notice && (
        <p className="alert alert-success" role="status">
          {notice}
        </p>
      )}

      {load.kind === 'loading' && <FullPageSpinner label="Contracten laden…" />}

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

      {load.kind === 'ready' && <Contracts data={load.data} />}

      <Examples />
    </main>
  )
}

function Contracts({ data }: { data: ContractsList }) {
  return (
    <>
      {data.limit_notice && (
        <div className="alert alert-warning">
          <p>{withPlanHint(data.limit_notice, CONTRACT_LIMIT_HINT)}</p>
          <UpgradeLink />
        </div>
      )}

      {data.expiry_alerts.length > 0 && (
        <section className="card">
          <h2>Let op de einddatum</h2>
          <ul className="stack">
            {data.expiry_alerts.map((alert) => (
              <li key={alert.id} className={`signal ${alert.days < 0 ? 'tone-red' : 'tone-orange'}`}>
                <Link to={`/contracten/${alert.id}`}>
                  <strong>{alert.name}</strong>
                </Link>{' '}
                {expiryText(alert.days)}.
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Je contracten</h2>
        {data.contracts.length === 0 ? (
          <p className="muted">Je hebt nog geen contracten. Upload een contract om de analyse te starten.</p>
        ) : (
          <ul className="list">
            {data.contracts.map((contract) => (
              <ContractRow key={contract.id} contract={contract} />
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

/** Voorbeeldcontracten. Lukt het laden niet, dan blijft dit blok weg (het is geen kernfunctie). */
function Examples() {
  const [examples, setExamples] = useState<ExampleContract[]>([])

  useEffect(() => {
    const controller = new AbortController()
    contractsApi
      .examples(controller.signal)
      .then(setExamples)
      .catch(() => setExamples([]))
    return () => controller.abort()
  }, [])

  if (examples.length === 0) return null

  return (
    <section className="card">
      <h2>Voorbeeldcontracten</h2>
      <p className="muted">Bekijk wat de contractcontrole oplevert bij een goed en een risicovol contract.</p>
      <ul className="list">
        {examples.map((example) => (
          <li key={example.key}>
            <Link className="contract-row" to={`/contracten/voorbeelden/${example.key}`}>
              <span className="contract-row-main">
                <strong>{example.title}</strong>
                <span className="list-sub">{example.description}</span>
              </span>
              <span className="contract-row-badges">
                <span className={`badge ${example.tone === 'red' ? 'tone-red' : 'tone-green'}`}>{example.label}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ContractRow({ contract }: { contract: ContractSummary }) {
  const analysis = analysisStatusLabel(contract.analysis_status)
  const costs = contract.costs
  const weekly = costs?.enabled && costs.week_gross_cents !== null ? `${formatCents(costs.week_gross_cents)} per week` : ''

  return (
    <li>
      <Link className="contract-row" to={`/contracten/${contract.id}`}>
        <span className="contract-row-main">
          <strong>{contract.name}</strong>
          <span className="list-sub">
            {contract.type} · {endDateLabel(contract)}
            {analysis ? ` · ${analysis}` : ''}
          </span>
          {weekly && <span className="list-sub contract-row-costs">Vaste kosten: {weekly} incl. btw</span>}
        </span>
        <span className="contract-row-badges">
          {costs?.needs_running_check && <span className="badge tone-orange">Loopt dit contract nog?</span>}
          <span className={`badge ${statusTone(contract)}`}>{contract.status}</span>
          <span className={`badge ${riskTone(contract.risk_key)}`}>Risico: {riskLabel(contract.risk_key)}</span>
        </span>
      </Link>
    </li>
  )
}
