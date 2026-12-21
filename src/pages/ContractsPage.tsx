import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { contractsApi, type ContractSummary, type ContractsList } from '../api/contracts'
import { isApiError } from '../api/http'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { sitePage } from '../config'
import { analysisStatusLabel, endDateLabel, expiryText, riskLabel, riskTone, statusTone } from '../lib/contracts'
import { openExternal } from '../native/openExternal'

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
    </main>
  )
}

function Contracts({ data }: { data: ContractsList }) {
  return (
    <>
      {data.limit_notice && (
        <div className="alert alert-warning">
          <p>{data.limit_notice}</p>
          <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('abonnementen'))}>
            Bekijk abonnementen op de website
          </button>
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
          <>
            <p className="muted">Je hebt nog geen contracten. Upload een contract op de website om de analyse te starten.</p>
            <button className="button button-secondary" type="button" onClick={() => void openExternal(sitePage('contracten'))}>
              Contract uploaden op de website
            </button>
          </>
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

function ContractRow({ contract }: { contract: ContractSummary }) {
  const analysis = analysisStatusLabel(contract.analysis_status)

  return (
    <li>
      <Link className="contract-row" to={`/contracten/${contract.id}`}>
        <span className="contract-row-main">
          <strong>{contract.name}</strong>
          <span className="list-sub">
            {contract.type} · {endDateLabel(contract)}
            {analysis ? ` · ${analysis}` : ''}
          </span>
        </span>
        <span className="contract-row-badges">
          <span className={`badge ${statusTone(contract)}`}>{contract.status}</span>
          <span className={`badge ${riskTone(contract.risk_key)}`}>Risico: {riskLabel(contract.risk_key)}</span>
        </span>
      </Link>
    </li>
  )
}
