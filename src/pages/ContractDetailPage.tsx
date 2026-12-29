import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { contractsApi, type ContractDetail } from '../api/contracts'
import { isApiError } from '../api/http'
import { ContractAnalysisView } from '../components/ContractAnalysisView'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { endDateLabel, statusTone } from '../lib/contracts'
import type { ContractsLocationState } from './ContractsPage'
import { UpgradeLink } from '../components/UpgradeLink'
import { CONTRACT_LIMIT_HINT, purchaseErrorText, withPlanHint } from '../native/purchaseLinks'
import { BackLink } from '../components/BackLink'
import { ContractCostsSection } from '../components/ContractCosts'
import { ContractDetailsCard } from '../components/ContractDetailsCard'
import type { ContractCosts } from '../api/contractCosts'
import { showCostsDeleteNote } from '../lib/contractCosts'

/** Zo vaak de status opvragen zolang de analyse loopt, net als de website. */
export const STATUS_POLL_MS = 2500

type Load =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; detail: ContractDetail }

type Notice = { tone: 'error' | 'info'; text: string; upgrade?: boolean }

export function ContractDetailPage() {
  const params = useParams()
  const id = Number(params.id)
  const navigate = useNavigate()
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState<'reanalyse' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  /** Laadt het blok vaste kosten opnieuw, bijv. na een nieuwe leverancier. */
  const [costsReloadKey, setCostsReloadKey] = useState(0)
  /** Laatst geladen vaste kosten; null = ophalen mislukt, undefined = nog niet geladen. */
  const [costsData, setCostsData] = useState<ContractCosts | null | undefined>(undefined)
  /** Na een wijziging aan de vaste kosten: het contract stil opnieuw laden (einddatum, status). */
  const reloadContract = useCallback(() => setReloadKey((k) => k + 1), [])
  const reloadAll = useCallback(() => {
    setReloadKey((k) => k + 1)
    setCostsReloadKey((k) => k + 1)
  }, [])

  useEffect(() => {
    if (!Number.isInteger(id) || id <= 0) {
      setLoad({ kind: 'not-found' })
      return
    }
    const controller = new AbortController()
    setLoad((prev) => (prev.kind === 'ready' ? prev : { kind: 'loading' }))

    contractsApi
      .detail(id, controller.signal)
      .then((detail) => setLoad({ kind: 'ready', detail }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        if (isApiError(err) && err.status === 404) {
          setLoad({ kind: 'not-found' })
          return
        }
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'Het contract kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [id, reloadKey])

  const processing = load.kind === 'ready' && load.detail.analysis.status === 'processing'

  // Zolang de analyse loopt: de status volgen en daarna het contract opnieuw laden.
  useEffect(() => {
    if (!processing) return
    const controller = new AbortController()
    let timer = 0
    const tick = () => {
      contractsApi
        .status(id, controller.signal)
        .then((status) => {
          if (status.status === 'processing') {
            timer = window.setTimeout(tick, STATUS_POLL_MS)
            return
          }
          // Mislukt: de foutmelding staat na het herladen in het analyseblok
          // (ContractAnalysisView), dus hier geen tweede melding.
          setNotice(status.status === 'failed' ? null : { tone: 'info', text: 'Contract is opnieuw geanalyseerd.' })
          setReloadKey((k) => k + 1)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          // Tijdelijke fout: het later opnieuw proberen, zoals de website.
          timer = window.setTimeout(tick, STATUS_POLL_MS)
        })
    }
    timer = window.setTimeout(tick, STATUS_POLL_MS)

    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [processing, id])

  const reanalyse = useCallback(async () => {
    if (load.kind !== 'ready') return
    setBusy('reanalyse')
    setNotice(null)
    try {
      const status = await contractsApi.reanalyse(id)
      if (status.status === 'processing') {
        setNotice({ tone: 'info', text: 'De analyse is gestart. De resultaten verschijnen hier zodra ze klaar zijn.' })
        setLoad({ kind: 'ready', detail: { ...load.detail, analysis: { ...load.detail.analysis, status: 'processing', error: '' } } })
      } else {
        // Niet ingepland: de server heeft de fout op het contract gezet; die
        // staat na het herladen in het analyseblok.
        setReloadKey((k) => k + 1)
      }
    } catch (err) {
      if (isApiError(err) && err.status === 401) return
      if (isApiError(err) && err.status === 404) {
        setLoad({ kind: 'not-found' })
        return
      }
      setNotice({
        tone: 'error',
        text: isApiError(err) ? purchaseErrorText(err.code, err.message) : 'De analyse kon niet worden gestart. Probeer het opnieuw.',
        upgrade: isApiError(err) && err.code === 'hw_contract_analysis_limit',
      })
    } finally {
      setBusy(null)
    }
  }, [id, load])

  const remove = useCallback(async () => {
    setBusy('delete')
    setNotice(null)
    try {
      const result = await contractsApi.remove(id)
      const state: ContractsLocationState = { notice: result.message || 'Contract is verwijderd.' }
      navigate('/contracten', { replace: true, state })
    } catch (err) {
      setConfirmDelete(false)
      if (isApiError(err) && err.status === 401) return
      if (isApiError(err) && err.status === 404) {
        setLoad({ kind: 'not-found' })
        return
      }
      setNotice({ tone: 'error', text: isApiError(err) ? err.message : 'Het contract kon niet worden verwijderd.' })
    } finally {
      setBusy(null)
    }
  }, [id, navigate])

  return (
    <main className="content">
      <BackLink to="/contracten">
        Contracten
      </BackLink>

      {load.kind === 'loading' && <FullPageSpinner label="Contract laden…" />}

      {load.kind === 'not-found' && (
        <section className="card">
          <h2>Contract niet gevonden</h2>
          <p className="muted">Dit contract bestaat niet (meer) of hoort niet bij je account.</p>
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
        <Contract
          detail={load.detail}
          notice={notice}
          busy={busy}
          onReanalyse={() => void reanalyse()}
          onDelete={() => setConfirmDelete(true)}
        >
          <ContractDetailsCard
            contract={load.detail.contract}
            onUncertain={reloadAll}
            onSaved={(contract) => {
              setLoad((prev) => (prev.kind === 'ready' ? { kind: 'ready', detail: { ...prev.detail, contract: { ...prev.detail.contract, ...contract } } } : prev))
              setCostsReloadKey((k) => k + 1)
            }}
          />
          <ContractCostsSection contractId={load.detail.contract.id} reloadKey={costsReloadKey} onChanged={reloadContract} onLoaded={setCostsData} />
        </Contract>
      )}

      {confirmDelete && load.kind === 'ready' && (
        <ConfirmDeleteDialog
          name={load.detail.contract.name}
          costsNote={showCostsDeleteNote(costsData)}
          busy={busy === 'delete'}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </main>
  )
}

function Contract({
  detail,
  notice,
  busy,
  onReanalyse,
  onDelete,
  children,
}: {
  detail: ContractDetail
  notice: Notice | null
  busy: 'reanalyse' | 'delete' | null
  onReanalyse: () => void
  onDelete: () => void
  /** Contractgegevens en vaste kosten, tussen de kaart en de analyse. */
  children?: ReactNode
}) {
  const { contract, analysis } = detail
  const processing = analysis.status === 'processing'

  return (
    <>
      <div className="page-header">
        <h1>{contract.name}</h1>
      </div>

      <section className="card">
        <dl className="details">
          <div>
            <dt>Type</dt>
            <dd>{contract.type}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <span className={`badge ${statusTone(contract)}`}>{contract.status}</span>
            </dd>
          </div>
          <div>
            <dt>Einddatum</dt>
            <dd>{endDateLabel(contract)}</dd>
          </div>
        </dl>

        {notice && (
          <div className={`alert ${notice.tone === 'error' ? 'alert-error' : 'alert-info'}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
            <p>{notice.text}</p>
            {notice.upgrade && (
              <UpgradeLink />
            )}
          </div>
        )}

        <div className="button-row">
          <button
            className="button button-primary"
            type="button"
            onClick={onReanalyse}
            disabled={busy !== null || processing || !detail.can_reanalyse}
          >
            {busy === 'reanalyse' ? 'Starten…' : 'Opnieuw analyseren'}
          </button>
          <Link className="button button-secondary" to={`/contracten/${contract.id}/document`}>
            Document bekijken
          </Link>
          <button className="button button-danger" type="button" onClick={onDelete} disabled={busy !== null}>
            Verwijderen
          </button>
        </div>
        {!detail.can_reanalyse && !processing && (
          <p className="field-hint">
            {withPlanHint('Je analyselimiet voor deze maand is bereikt.', CONTRACT_LIMIT_HINT)}{' '}
            <UpgradeLink />
          </p>
        )}
      </section>

      {children}

      <ContractAnalysisView analysis={analysis} />
    </>
  )
}

function ConfirmDeleteDialog({
  name,
  costsNote,
  busy,
  onConfirm,
  onCancel,
}: {
  name: string
  /** Bestaande kostenposten blijven staan en tellen mee. */
  costsNote: boolean
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const cancelButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelButton.current?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !busy) onCancel()
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-text">
        <h2 id="delete-title">Contract verwijderen?</h2>
        <p id="delete-text">
          Weet je zeker dat je <strong>{name}</strong> wilt verwijderen? Het contract en de analyse verdwijnen uit je overzicht.
        </p>
        {costsNote && <p>Kostenposten die al uit dit contract zijn gemaakt, blijven staan en blijven meetellen. Wil je ze niet meer meetellen, weiger ze dan in Kosten.</p>}
        <div className="stack">
          <button className="button button-danger" type="button" disabled={busy} onClick={onConfirm}>
            {busy ? 'Verwijderen…' : 'Ja, verwijderen'}
          </button>
          <button ref={cancelButton} className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}
