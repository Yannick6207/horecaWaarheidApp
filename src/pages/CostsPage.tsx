import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  costsApi,
  MAX_BULK_CONFIRM,
  type ConfirmOptions,
  type CostDuplicateMatch,
  type CostItem,
  type CostManualLeading,
  type CostResolve,
  type CostSaved,
  type CostsOverview,
  type CostStatus,
  COST_STATUSES,
} from '../api/costs'
import { isApiError } from '../api/http'
import { useAuth } from '../auth/authContext'
import { BulkSummaryDialog, BusyDialog, CostForm, DeleteCostDialog, DuplicateDialog, ManualLeadingDialog, WeekSummary } from '../components/CostParts'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { Pagination } from '../components/Pagination'
import { UpgradeLink } from '../components/UpgradeLink'
import { CATEGORY_LABELS, costTitle, isoWeekKey, mondayOfWeek, sourceLabel, STATUS_TABS, weekLabel } from '../lib/costs'
import { COST_OVERLAP_TEXT } from '../lib/contractCosts'
import { confirmCost, confirmCostsInBulk, STALE_CODES, type BulkGroup, type BulkSummary } from '../lib/costsConfirm'
import { notifyFinancialChanged, setCostsPendingCount } from '../lib/costsStore'
import { formatCents, formatDay } from '../lib/format'
import { MOBILE_NOTICES, purchaseErrorText, purchaseNoticeText } from '../native/purchaseLinks'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: CostsOverview }
type Notice = { tone: 'success' | 'error' | 'warning' | 'info'; text: string; upgrade?: boolean; links?: Array<{ to: string; label: string }> }
type Action = 'confirm' | 'reject' | 'reopen' | 'delete'

type Dialog =
  | { kind: 'duplicate'; item?: CostItem; matches: CostDuplicateMatch[]; bulk: boolean; resolve: (allow: boolean) => void }
  | { kind: 'manual'; item?: CostItem; info: CostManualLeading; count?: number; bulk: boolean; resolve: (choice: CostResolve | null) => void }
  | { kind: 'busy'; retry: () => void }
  | { kind: 'delete'; item: CostItem }
  | { kind: 'summary'; summary: BulkSummary; items: Map<number, CostItem> }

type FormState = { kind: 'new' } | { kind: 'edit'; item: CostItem } | null

const READ_ONLY_TEXT = 'Kosten toevoegen, bevestigen en weigeren kan met een abonnement met volledige financiële invoer. Je kunt je kosten wel bekijken.'

/**
 * Kosten: losse kostenposten met de lijst "Te bevestigen". Een post telt pas
 * mee in het weekbedrag als hij bevestigd is. Na elke wijziging laden ook
 * dashboard, rapporten en invoer opnieuw (notifyFinancialChanged).
 */
export function CostsPage() {
  const { user } = useAuth()
  // ?week=2026-W53&status=confirmed: bijv. vanuit een contract naar één week.
  const [searchParams] = useSearchParams()
  const [status, setStatus] = useState<CostStatus>(() => initialStatus(searchParams.get('status')))
  const [page, setPage] = useState(1)
  const [weekKey, setWeekKey] = useState(() => initialWeek(searchParams.get('week')))
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [refreshing, setRefreshing] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [form, setForm] = useState<FormState>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState<{ id: number | 'bulk'; action: Action } | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  /** Eén actie tegelijk; een ref, zodat ook twee klikken in hetzelfde moment worden tegengehouden. */
  const busyRef = useRef(false)
  const formRef = useRef<HTMLDivElement>(null)
  /** Er staat al een lijst: een mislukte verversing wordt dan een melding in plaats van een foutscherm. */
  const hasData = useRef(false)
  const userId = user?.id

  useEffect(() => {
    const controller = new AbortController()
    setRefreshing(true)
    setLoad((prev) => (prev.kind === 'ready' ? prev : { kind: 'loading' }))

    costsApi
      .list({ status, week_key: weekKey || undefined, page }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        if (data.page > data.pages && page > 1) {
          setPage(data.pages)
          return
        }
        hasData.current = true
        setLoad({ kind: 'ready', data })
        if (userId != null) setCostsPendingCount(userId, data.pending_count)
        // Alleen posten die nog in de lijst staan blijven geselecteerd.
        setSelected((current) => new Set(data.items.filter((item) => current.has(item.id) && item.status === 'pending').map((item) => item.id)))
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        if (hasData.current) {
          setNotice({ tone: 'error', text: 'De lijst kon niet ververst worden. Probeer het opnieuw.' })
          return
        }
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De kosten konden niet geladen worden.' })
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false)
      })

    return () => controller.abort()
  }, [status, weekKey, page, reloadKey, userId])

  const reload = () => setReloadKey((key) => key + 1)

  /** Na elke wijziging: lijst, badge en de andere schermen opnieuw laden. */
  const changed = () => {
    reload()
    notifyFinancialChanged()
  }

  const header = (
    <div className="page-header">
      <h1>Kosten</h1>
    </div>
  )

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Kosten laden…" />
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
          <button className="button button-primary" type="button" onClick={reload}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const { data } = load
  const canWrite = data.can_write
  const itemsById = new Map(data.items.map((item) => [item.id, item]))
  const week = weekKey ? data.weeks.find((w) => w.week_key === weekKey) : undefined
  const selectable = canWrite && status === 'pending'
  const pendingIds = data.items.filter((item) => item.status === 'pending').map((item) => item.id)

  /* ---------------------------------------------------------------------
   * Vragen aan de gebruiker (beloftes die de dialoog oplost)
   * ------------------------------------------------------------------ */

  const askDuplicate = (item: CostItem | undefined, matches: CostDuplicateMatch[], bulk: boolean) =>
    new Promise<boolean>((resolve) =>
      setDialog({
        kind: 'duplicate',
        item,
        matches,
        bulk,
        resolve: (allow) => {
          setDialog(null)
          resolve(allow)
        },
      }),
    )

  const askManual = (item: CostItem | undefined, info: CostManualLeading, bulk: boolean, count?: number) =>
    new Promise<CostResolve | null>((resolve) =>
      setDialog({
        kind: 'manual',
        item,
        info,
        bulk,
        count,
        resolve: (choice) => {
          setDialog(null)
          resolve(choice)
        },
      }),
    )

  /* ---------------------------------------------------------------------
   * Acties
   * ------------------------------------------------------------------ */

  /** Fout bij een actie: melding, en bij een verouderde lijst verversen. */
  const showError = (err: unknown, fallback: string, retry?: () => void) => {
    if (isApiError(err) && err.status === 401) return
    if (isApiError(err) && err.code === 'hw_costs_busy' && retry) {
      setDialog({ kind: 'busy', retry })
      return
    }
    if (isApiError(err)) {
      setNotice({ tone: 'error', text: purchaseErrorText(err.code, err.message), upgrade: err.code === 'hw_costs_feature_required' })
      if ((STALE_CODES as readonly string[]).includes(err.code) || err.code === 'hw_costs_feature_required' || err.code === 'hw_costs_not_deletable') reload()
      return
    }
    setNotice({ tone: 'error', text: fallback })
  }

  const begin = (id: number | 'bulk', action: Action): boolean => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy({ id, action })
    setNotice(null)
    return true
  }

  const end = () => {
    busyRef.current = false
    setBusy(null)
  }

  const confirmedNotice = (saved: CostSaved): Notice => {
    const category = saved.item.category
    const amount = saved.week.categories[category]?.week_cents ?? 0
    if (saved.item.counts === false) {
      return { tone: 'info', text: `${costTitle(saved.item)} is bevestigd, maar telt niet mee: het handmatige weekbedrag is leidend.` }
    }
    return { tone: 'success', text: `${costTitle(saved.item)} is bevestigd. ${CATEGORY_LABELS[category]} in ${weekLabel(saved.week.week_key)}: ${formatCents(amount)}.` }
  }

  const confirmOne = async (item: CostItem, initial: ConfirmOptions = {}) => {
    if (!begin(item.id, 'confirm')) return
    try {
      const outcome = await confirmCost(item.id, {
        duplicate: (matches) => askDuplicate(item, matches, false),
        manual: (info) => askManual(item, info, false),
      }, initial)
      if (outcome.kind === 'confirmed') {
        setNotice(confirmedNotice(outcome.saved))
        changed()
      } else if (outcome.kind === 'busy') {
        setDialog({ kind: 'busy', retry: () => void confirmOne(item, outcome.options) })
      } else if (outcome.kind === 'stale') {
        setNotice({ tone: 'error', text: outcome.message })
        reload()
      } else if (outcome.kind === 'error') {
        showError(outcome.error, 'Bevestigen is mislukt. Probeer het opnieuw.')
      }
    } finally {
      end()
    }
  }

  const simpleAction = async (item: CostItem, action: 'reject' | 'reopen' | 'delete') => {
    if (!begin(item.id, action)) return
    try {
      if (action === 'delete') {
        await costsApi.remove(item.id)
        setDialog(null)
        setNotice({ tone: 'success', text: `${costTitle(item)} is verwijderd.` })
      } else {
        const saved = action === 'reject' ? await costsApi.reject(item.id) : await costsApi.reopen(item.id)
        setNotice({
          tone: 'success',
          text: action === 'reject' ? `${costTitle(saved.item)} is geweigerd.` : `${costTitle(saved.item)} staat weer bij Te bevestigen.`,
        })
      }
      changed()
    } catch (err) {
      if (action === 'delete') setDialog(null)
      const fallback = action === 'delete' ? 'Verwijderen is mislukt.' : action === 'reject' ? 'Weigeren is mislukt.' : 'Heropenen is mislukt.'
      showError(err, fallback, () => {
        setDialog(null)
        void simpleAction(item, action)
      })
    } finally {
      end()
    }
  }

  const confirmSelected = async () => {
    const ids = pendingIds.filter((id) => selected.has(id)).slice(0, MAX_BULK_CONFIRM)
    if (ids.length === 0 || !begin('bulk', 'confirm')) return
    const items = new Map(itemsById)
    try {
      const summary = await confirmCostsInBulk(ids, {
        duplicate: (id, matches) => askDuplicate(items.get(id), matches, true),
        resolution: (group: BulkGroup) => askManual(undefined, group.info, true, group.ids.length),
      })
      setSelected(new Set())
      setDialog({ kind: 'summary', summary, items })
      if (summary.confirmed.length > 0) changed()
      else reload()
    } finally {
      end()
    }
  }

  /* ---------------------------------------------------------------------
   * Weergave
   * ------------------------------------------------------------------ */

  const chooseTab = (next: CostStatus) => {
    if (next === status) return
    setStatus(next)
    setPage(1)
    setSelected(new Set())
  }

  const chooseWeek = (next: string) => {
    setWeekKey(next)
    setPage(1)
    setSelected(new Set())
  }

  const openForm = (next: FormState) => {
    setForm(next)
    setNotice(null)
    window.setTimeout(() => formRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 0)
  }

  const toggle = (id: number) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else if (next.size < MAX_BULK_CONFIRM) next.add(id)
      return next
    })

  const allSelected = pendingIds.length > 0 && pendingIds.every((id) => selected.has(id))
  const working = busy !== null

  return (
    <main className="content">
      <div className="page-header">
        <h1>Kosten</h1>
        {canWrite && !form && (
          <button className="button button-primary" type="button" onClick={() => openForm({ kind: 'new' })}>
            Kost toevoegen
          </button>
        )}
      </div>

      {!canWrite && (
        <div className="alert alert-info">
          <p>{purchaseNoticeText(READ_ONLY_TEXT, `${MOBILE_NOTICES.notInPlan} Je kunt je kosten wel bekijken.`)}</p>
          <UpgradeLink />
        </div>
      )}

      {notice && (
        <div className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          <p>{notice.text}</p>
          {notice.links?.map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
          {notice.upgrade && <UpgradeLink />}
        </div>
      )}

      <div ref={formRef}>
        {canWrite && form && (
          <CostForm
            key={form.kind === 'edit' ? `edit-${form.item.id}` : 'new'}
            item={form.kind === 'edit' ? form.item : undefined}
            today={data.today}
            onSaved={(saved) => {
              setForm(null)
              const text = form.kind === 'edit' ? `${costTitle(saved.item)} is gewijzigd.` : `${costTitle(saved.item)} staat bij Te bevestigen.`
              // Niet-blokkerend: bijv. dezelfde leverancier en kostensoort als een actief contract.
              const warnings = saved.warnings.filter((warning) => warning.message)
              setNotice(
                warnings.length > 0
                  ? {
                      tone: 'warning',
                      text: `${text} ${warnings.map((warning) => warning.message).join(' ')}`,
                      links: warnings.filter((w) => w.contract_id > 0).map((w) => ({ to: `/contracten/${w.contract_id}`, label: `Contract ${w.contract_name || 'bekijken'}` })),
                    }
                  : { tone: 'success', text },
              )
              changed()
            }}
            onUncertain={changed}
            onCancel={() => setForm(null)}
          />
        )}
      </div>

      <div className="segmented cost-tabs" role="tablist" aria-label="Status">
        {STATUS_TABS.map((tab) => (
          <button key={tab.status} type="button" role="tab" aria-selected={status === tab.status} className={status === tab.status ? 'active' : ''} onClick={() => chooseTab(tab.status)}>
            {tab.label}
            {tab.status === 'pending' && data.pending_count > 0 && <span className="nav-count">{data.pending_count}</span>}
          </button>
        ))}
      </div>

      <section className="card cost-week-filter">
        <label className="field">
          <span>Week</span>
          <input type="date" name="week" max={data.today || undefined} value={weekKey ? mondayOfWeek(weekKey) : ''} onChange={(e) => chooseWeek(isoWeekKey(e.target.value))} />
          <small className="field-hint">{weekKey ? `Alleen ${weekLabel(weekKey)}.` : 'Kies een dag om één week en de weekbedragen te zien.'}</small>
        </label>
        {weekKey && (
          <button className="button button-secondary button-small" type="button" onClick={() => chooseWeek('')}>
            Alle weken
          </button>
        )}
      </section>

      {week && <WeekSummary week={week} />}

      <section className="card" aria-busy={refreshing} aria-label={STATUS_TABS.find((t) => t.status === status)?.label}>
        {selectable && pendingIds.length > 0 && (
          <div className="cost-bulk">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={allSelected}
                disabled={working}
                onChange={() => setSelected(allSelected ? new Set() : new Set(pendingIds.slice(0, MAX_BULK_CONFIRM)))}
              />
              <span>Alles selecteren</span>
            </label>
            {selected.size > 0 && (
              <div className="button-row">
                <button className="button button-primary button-small" type="button" disabled={working} onClick={() => void confirmSelected()}>
                  {busy?.id === 'bulk' ? 'Bevestigen…' : `${selected.size} bevestigen`}
                </button>
                <button className="button button-link button-small" type="button" disabled={working} onClick={() => setSelected(new Set())}>
                  Selectie wissen
                </button>
              </div>
            )}
          </div>
        )}

        {data.items.length === 0 ? (
          <EmptyList status={status} week={weekKey} canWrite={canWrite} />
        ) : (
          <ul className="stack cost-list">
            {data.items.map((item) => (
              <CostRow
                key={item.id}
                item={item}
                canWrite={canWrite}
                selectable={selectable}
                selected={selected.has(item.id)}
                busyAction={busy && busy.id === item.id ? busy.action : null}
                disabled={working}
                onToggle={() => toggle(item.id)}
                onWeek={() => chooseWeek(item.week_key)}
                onConfirm={() => void confirmOne(item)}
                onEdit={() => openForm({ kind: 'edit', item })}
                onReject={() => void simpleAction(item, 'reject')}
                onReopen={() => void simpleAction(item, 'reopen')}
                onDelete={() => setDialog({ kind: 'delete', item })}
              />
            ))}
          </ul>
        )}

        <Pagination label="Pagina's met kosten" page={data.page} totalPages={data.pages} onPage={setPage} />
      </section>

      {dialog?.kind === 'duplicate' && <DuplicateDialog item={dialog.item} matches={dialog.matches} bulk={dialog.bulk} onChoose={dialog.resolve} />}
      {dialog?.kind === 'manual' && <ManualLeadingDialog item={dialog.item} info={dialog.info} count={dialog.count} bulk={dialog.bulk} onChoose={dialog.resolve} />}
      {dialog?.kind === 'busy' && (
        <BusyDialog
          busy={working}
          onRetry={() => {
            const retry = dialog.retry
            setDialog(null)
            retry()
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteCostDialog item={dialog.item} busy={busy?.action === 'delete'} onConfirm={() => void simpleAction(dialog.item, 'delete')} onCancel={() => setDialog(null)} />
      )}
      {dialog?.kind === 'summary' && <BulkSummaryDialog summary={dialog.summary} items={dialog.items} onClose={() => setDialog(null)} />}
    </main>
  )
}

function initialStatus(value: string | null): CostStatus {
  return (COST_STATUSES as readonly string[]).includes(value ?? '') ? (value as CostStatus) : 'pending'
}

function initialWeek(value: string | null): string {
  return value && /^\d{4}-W\d{2}$/.test(value) ? value : ''
}

/** Herkomst: bij een contractpost de naam met een link, of "Contract (verwijderd)". */
function SourceText({ item }: { item: CostItem }) {
  if (item.source === 'contract') {
    if (item.contract && item.contract.name) {
      return (
        <>
          {' · '}Contract ·{' '}
          <Link to={`/contracten/${item.contract.id}`}>{item.contract.name}</Link>
        </>
      )
    }
    return <>{' · Contract (verwijderd)'}</>
  }
  const source = sourceLabel(item.source)
  return source ? <>{` · ${source}`}</> : null
}

function EmptyList({ status, week, canWrite }: { status: CostStatus; week: string; canWrite: boolean }) {
  const where = week ? ` in ${weekLabel(week)}` : ''
  const text =
    status === 'pending'
      ? `Er zijn geen kosten om te bevestigen${where}.${canWrite ? ' Voeg een kost toe met de knop hierboven.' : ''}`
      : status === 'confirmed'
        ? `Er zijn nog geen bevestigde kosten${where}.`
        : `Er zijn geen geweigerde kosten${where}.`
  return <p className="muted">{text}</p>
}

function CostRow({
  item,
  canWrite,
  selectable,
  selected,
  busyAction,
  disabled,
  onToggle,
  onWeek,
  onConfirm,
  onEdit,
  onReject,
  onReopen,
  onDelete,
}: {
  item: CostItem
  canWrite: boolean
  selectable: boolean
  selected: boolean
  busyAction: Action | null
  disabled: boolean
  onToggle: () => void
  onWeek: () => void
  onConfirm: () => void
  onEdit: () => void
  onReject: () => void
  onReopen: () => void
  onDelete: () => void
}) {
  const title = costTitle(item)
  const subtitle = item.supplier.trim() && item.description.trim() ? item.description : ''

  return (
    <li className="advice cost-item">
      <div className="cost-item-head">
        {selectable && item.status === 'pending' && (
          <input type="checkbox" className="cost-select" checked={selected} disabled={disabled} onChange={onToggle} aria-label={`${title} selecteren`} />
        )}
        <div className="cost-item-main">
          <strong>{title}</strong>
          {subtitle && <small className="muted">{subtitle}</small>}
          <small className="muted">
            {CATEGORY_LABELS[item.category]} · {formatDay(item.cost_date)} ·{' '}
            <button className="button-link cost-week-link" type="button" onClick={onWeek}>
              {weekLabel(item.week_key)}
            </button>
            {item.document_number && ` · ${item.document_number}`}
            <SourceText item={item} />
          </small>
          {item.status === 'confirmed' && item.auto_confirmed && <span className="badge tone-green cost-auto">Automatisch bevestigd</span>}
        </div>
        <div className="cost-amounts">
          <strong>{formatCents(item.gross_cents)}</strong>
          <small className="muted">{formatCents(item.net_cents)} excl. btw</small>
        </div>
      </div>

      {item.status === 'pending' && item.possible_duplicate && (
        <p className="alert alert-warning small">Deze post lijkt op een post die al bestaat. Controleer of hij niet dubbel is voordat je bevestigt.</p>
      )}
      {item.status === 'pending' && item.cost_overlap && <p className="alert alert-warning small">{COST_OVERLAP_TEXT} Controleer of die niet dezelfde kosten zijn voordat je bevestigt.</p>}
      {item.status === 'pending' && item.contract_overlap.length > 0 && (
        <p className="alert alert-warning small">
          Deze kosten tellen mogelijk al mee via {item.contract_overlap.length === 1 ? 'een contract' : 'contracten'} met dezelfde leverancier en kostensoort.{' '}
          {item.contract_overlap.map((id, index) => (
            <span key={id}>
              {index > 0 && ' · '}
              <Link to={`/contracten/${id}`}>Bekijk contract</Link>
            </span>
          ))}
        </p>
      )}
      {item.status === 'confirmed' && item.counts === false && <p className="muted small">Telt niet mee, handmatig weekbedrag is leidend</p>}

      {canWrite && (
        <div className="button-row">
          {item.status === 'pending' && (
            <button className="button button-primary button-small" type="button" disabled={disabled} onClick={onConfirm}>
              {busyAction === 'confirm' ? 'Bevestigen…' : 'Bevestigen'}
            </button>
          )}
          {item.status === 'pending' && item.can_edit && (
            <button className="button button-secondary button-small" type="button" disabled={disabled} onClick={onEdit}>
              Wijzigen
            </button>
          )}
          {(item.status === 'confirmed' || item.status === 'rejected') && (
            <button className="button button-secondary button-small" type="button" disabled={disabled} onClick={onReopen}>
              {busyAction === 'reopen' ? 'Heropenen…' : 'Heropenen'}
            </button>
          )}
          {(item.status === 'pending' || item.status === 'confirmed') && (
            <button className="button button-secondary button-small" type="button" disabled={disabled} onClick={onReject}>
              {busyAction === 'reject' ? 'Weigeren…' : 'Weigeren'}
            </button>
          )}
          {item.can_delete && (
            <button className="button button-link button-small" type="button" disabled={disabled} onClick={onDelete}>
              Verwijderen
            </button>
          )}
        </div>
      )}
    </li>
  )
}
