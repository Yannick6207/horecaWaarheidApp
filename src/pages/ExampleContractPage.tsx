import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { contractsApi, type ExampleContractDetail } from '../api/contracts'
import { isApiError } from '../api/http'
import { ContractAnalysisView } from '../components/ContractAnalysisView'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { BackLink } from '../components/BackLink'

type Load = { kind: 'loading' } | { kind: 'not-found' } | { kind: 'error'; message: string } | { kind: 'ready'; detail: ExampleContractDetail }

/** Een voorbeeldcontract met de analyse, om te zien wat de contractcontrole oplevert. */
export function ExampleContractPage() {
  const { key = '' } = useParams()
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    contractsApi
      .example(key, controller.signal)
      .then((detail) => setLoad({ kind: 'ready', detail }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        if (isApiError(err) && err.status === 404) {
          setLoad({ kind: 'not-found' })
          return
        }
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'Het voorbeeld kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [key, reloadKey])

  return (
    <main className="content">
      <BackLink to="/contracten">
        Contracten
      </BackLink>

      {/* De eerste weergave kan even duren: dan wordt het voorbeeld eenmalig geanalyseerd. */}
      {load.kind === 'loading' && <FullPageSpinner label="Voorbeeld laden…" />}

      {load.kind === 'not-found' && (
        <section className="card">
          <h2>Voorbeeld niet gevonden</h2>
          <p className="muted">Dit voorbeeldcontract bestaat niet.</p>
        </section>
      )}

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

      {load.kind === 'ready' && (
        <>
          <div className="page-header">
            <h1>{load.detail.example.title}</h1>
          </div>
          <section className="card">
            <span className={`badge ${load.detail.example.tone === 'red' ? 'tone-red' : 'tone-green'}`}>{load.detail.example.label}</span>
            <p>{load.detail.example.description}</p>
            <p className="field-hint">Dit is een voorbeeld. Het telt niet mee voor je analyselimiet.</p>
            <div className="button-row">
              <Link className="button button-secondary" to={`/contracten/voorbeelden/${load.detail.example.key}/document`}>
                Document bekijken
              </Link>
            </div>
          </section>
          <ContractAnalysisView analysis={load.detail.analysis} />
        </>
      )}
    </main>
  )
}
