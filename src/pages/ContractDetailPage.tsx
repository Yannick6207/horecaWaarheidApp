import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { contractsApi, type AnalysisItem, type ChecklistItem, type ContractDetail } from '../api/contracts'
import { isApiError } from '../api/http'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { sitePage } from '../config'
import { endDateLabel, riskLabel, riskTone, scoreTone, statusTone } from '../lib/contracts'
import { formatDate } from '../lib/format'
import { openExternal } from '../native/openExternal'
import type { ContractsLocationState } from './ContractsPage'

/** Zo vaak de status opvragen zolang de analyse loopt, net als de website. */
export const STATUS_POLL_MS = 2500

type Load =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; detail: ContractDetail }

type Notice = { tone: 'error' | 'info'; text: string; upgrade?: boolean }

const ITEM_SECTIONS: Array<[keyof ContractDetail['analysis'], string]> = [
  ['points', 'Aandachtspunten'],
  ['main_risks', 'Belangrijkste risico’s'],
  ['hidden_risks', 'Verborgen risico’s'],
  ['missing_parts', 'Ontbrekende onderdelen'],
  ['positive_points', 'Sterke punten'],
  ['advice_items', 'Adviezen'],
  ['improvement_advice', 'Verbeteradvies'],
]

const PRIORITY_TONES: Record<string, string> = { high: 'tone-red', medium: 'tone-orange', low: 'tone-green' }

export function ContractDetailPage() {
  const params = useParams()
  const id = Number(params.id)
  const navigate = useNavigate()
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState<'reanalyse' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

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
          setNotice(
            status.status === 'failed'
              ? { tone: 'error', text: status.error || 'De analyse kon niet worden uitgevoerd.' }
              : { tone: 'info', text: 'Contract is opnieuw geanalyseerd.' },
          )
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
        setNotice({ tone: 'error', text: status.error || 'De analyse kon niet worden gestart. Probeer het opnieuw.' })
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
        text: isApiError(err) ? err.message : 'De analyse kon niet worden gestart. Probeer het opnieuw.',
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
      <Link className="back-link" to="/contracten">
        ← Contracten
      </Link>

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
        />
      )}

      {confirmDelete && load.kind === 'ready' && (
        <ConfirmDeleteDialog
          name={load.detail.contract.name}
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
}: {
  detail: ContractDetail
  notice: Notice | null
  busy: 'reanalyse' | 'delete' | null
  onReanalyse: () => void
  onDelete: () => void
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
              <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('abonnementen'))}>
                Bekijk abonnementen op de website
              </button>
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
          <button className="button button-danger" type="button" onClick={onDelete} disabled={busy !== null}>
            Verwijderen
          </button>
        </div>
        {!detail.can_reanalyse && !processing && (
          <p className="field-hint">
            Je analyselimiet voor deze maand is bereikt.{' '}
            <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('abonnementen'))}>
              Bekijk abonnementen op de website
            </button>
          </p>
        )}
      </section>

      <AnalysisView detail={detail} />
    </>
  )
}

function AnalysisView({ detail }: { detail: ContractDetail }) {
  const { analysis } = detail

  if (analysis.status === 'processing') {
    return (
      <section className="card" aria-live="polite">
        <h2>Je contract wordt geanalyseerd</h2>
        <div className="inline-progress" role="status">
          <span className="spinner" aria-hidden="true" />
          <p className="muted">Dit kan enkele ogenblikken duren. De resultaten verschijnen hier vanzelf.</p>
        </div>
      </section>
    )
  }

  if (analysis.status === 'missing') {
    return (
      <section className="card">
        <h2>Contractcontrole</h2>
        <p className="muted">Dit contract is nog niet geanalyseerd.</p>
      </section>
    )
  }

  const hasResult = analysis.score !== null || analysis.summary !== ''

  return (
    <>
      {analysis.status === 'failed' && (
        <p className="alert alert-error" role="alert">
          {analysis.error || 'De analyse kon niet worden uitgevoerd.'}
          {hasResult ? ' Hieronder staat de vorige analyse.' : ''}
        </p>
      )}

      {hasResult && (
        <section className="card">
          <h2>Contractcontrole</h2>
          <div className="contract-score">
            {analysis.score !== null && (
              <span className={`score ${scoreTone(analysis.score)}`} aria-label={`Score ${analysis.score} van 100`}>
                {analysis.score}
              </span>
            )}
            <div className="stack-tight">
              <span className={`badge ${riskTone(analysis.risk_key)}`}>Risico: {riskLabel(analysis.risk_key)}</span>
              <span className="list-sub">
                {[
                  analysis.confidence !== null ? `${analysis.confidence}% betrouwbaarheid` : '',
                  analysis.clauses_reviewed !== null ? `${analysis.clauses_reviewed} clausules beoordeeld` : '',
                  analysis.analyzed_at ? `laatst geanalyseerd ${formatDate(analysis.analyzed_at)}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          </div>
          {analysis.analyzed_at_requires_reanalysis && (
            <p className="field-hint">Van deze analyse is de datum onbekend. Analyseer het contract opnieuw voor een actuele beoordeling.</p>
          )}
          {analysis.summary && (
            <>
              <h3>Samenvatting</h3>
              <p>{analysis.summary}</p>
            </>
          )}
        </section>
      )}

      {ITEM_SECTIONS.map(([key, title]) => {
        const items = analysis[key] as AnalysisItem[]
        return items.length > 0 ? <ItemsCard key={key} title={title} items={items} /> : null
      })}

      {analysis.checklist_control.length > 0 && <ChecklistCard items={analysis.checklist_control} />}
    </>
  )
}

function ItemsCard({ title, items }: { title: string; items: AnalysisItem[] }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <ul className="stack">
        {items.map((item, index) => (
          <li key={index} className="advice">
            <div className="advice-head">
              <strong>{item.title}</strong>
              {item.priority_label && <span className={`badge ${PRIORITY_TONES[item.priority] ?? 'tone-neutral'}`}>{item.priority_label}</span>}
            </div>
            {item.description && <p>{item.description}</p>}
            {item.finding && (
              <p className="small">
                <strong>Bevinding:</strong> {item.finding}
              </p>
            )}
            {item.advice && (
              <p className="small">
                <strong>Advies:</strong> {item.advice}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ChecklistCard({ items }: { items: ChecklistItem[] }) {
  return (
    <section className="card">
      <h2>Checklistcontrole</h2>
      <ul className="stack">
        {items.map((item, index) => (
          <li key={index} className="advice">
            <div className="advice-head">
              <strong>{item.point}</strong>
              <span className="badge tone-neutral">{item.status_label}</span>
            </div>
            <p className="small">
              <strong>Bevinding:</strong> {item.finding}
            </p>
            <p className="small">
              <strong>Advies:</strong> {item.advice}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ConfirmDeleteDialog({
  name,
  busy,
  onConfirm,
  onCancel,
}: {
  name: string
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
