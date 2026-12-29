import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  contractCostsApi,
  isContractCostCategory,
  type AfterEnd,
  type AfterEndChoice,
  type ContractCostAmount,
  type ContractCostCategory,
  type ContractCostPeriod,
  type ContractCosts,
  type ContractCostUnchanged,
  type ContractCostWeek,
} from '../api/contractCosts'
import type { CostItem } from '../api/costs'
import { isApiError } from '../api/http'
import { useAuth } from '../auth/authContext'
import {
  AUTO_CONFIRM_HINT,
  COST_OVERLAP_TEXT,
  costsWeekLink,
  PERIOD_LABELS,
  PERIOD_SUFFIX,
  READ_ONLY_TEXT,
  rejectErrorText,
  lastErrorText,
  STOP_DATE_HINT,
  UNSUPPORTED_TEXT,
} from '../lib/contractCosts'
import { CATEGORY_LABELS, STATUS_LABELS, VAT_RATES, weekLabel } from '../lib/costs'
import { costsChangedElsewhere } from '../lib/costsStore'
import { formatCents, formatDay } from '../lib/format'
import { centsToInput, parseEuroCents, vatCents } from '../lib/money'
import { MOBILE_NOTICES, purchaseNoticeText } from '../native/purchaseLinks'
import { FieldError } from './FieldError'
import { UpgradeLink } from './UpgradeLink'
import { useDryRun, type DryRunState } from './useDryRun'
import { mapContractFields, useContractWrite, type WriteNotice, type WriteResult } from './useContractWrite'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: ContractCosts }

type Dialog =
  | { kind: 'after-end'; info: AfterEnd; resolve: (choice: AfterEndChoice | null) => void }
  | { kind: 'delete-amount'; row: ContractCostAmount; preview: ContractCosts }
  | { kind: 'disable' }

type Panel = 'amount' | 'settings' | null

/**
 * "Meetellen als vaste kosten" op de contractdetailpagina. Het weekbedrag
 * komt altijd van de server (dry_run of GET), nooit uit een eigen berekening.
 * Na elke wijziging laden badge, Kosten, dashboard, rapporten, invoer en
 * adviezen opnieuw.
 */
export function ContractCostsSection({
  contractId,
  reloadKey,
  onChanged,
  onLoaded,
}: {
  contractId: number
  reloadKey: number
  onChanged: () => void
  /** Geladen gegevens, of null als het ophalen mislukte (aantal posten onbekend). */
  onLoaded?: (data: ContractCosts | null) => void
}) {
  const { user } = useAuth()
  const userId = user?.id
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [ownReload, setOwnReload] = useState(0)
  const [notice, setNotice] = useState<WriteNotice | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const onLoadedRef = useRef(onLoaded)
  useEffect(() => {
    onLoadedRef.current = onLoaded
  })

  // De pagina weet zo of er posten zijn (melding bij verwijderen).
  useEffect(() => {
    if (load.kind === 'ready') onLoadedRef.current?.(load.data)
    else if (load.kind === 'error') onLoadedRef.current?.(null)
  }, [load])

  useEffect(() => {
    const controller = new AbortController()
    contractCostsApi
      .get(contractId, controller.signal)
      .then((data) => setLoad({ kind: 'ready', data }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setLoad((prev) => (prev.kind === 'ready' ? prev : { kind: 'error', message: isApiError(err) ? err.message : 'De vaste kosten konden niet geladen worden.' }))
      })
    return () => controller.abort()
  }, [contractId, reloadKey, ownReload])

  const reload = useCallback(() => setOwnReload((key) => key + 1), [])

  const askAfterEnd = useCallback(
    (info: AfterEnd) =>
      new Promise<AfterEndChoice | null>((resolve) =>
        setDialog({
          kind: 'after-end',
          info,
          resolve: (choice) => {
            setDialog(null)
            resolve(choice)
          },
        }),
      ),
    [],
  )

  const onUncertain = useCallback(() => {
    reload()
    costsChangedElsewhere(userId)
    onChanged()
  }, [reload, userId, onChanged])

  const { write, busy } = useContractWrite({ setNotice, onUncertain, askAfterEnd })

  /** Na een geslaagde wijziging: nieuwe gegevens tonen en de rest van de app laten verversen. */
  const applied = (data: ContractCosts) => {
    setLoad({ kind: 'ready', data })
    costsChangedElsewhere(userId)
    onChanged()
  }

  if (load.kind === 'loading') {
    return (
      <section className="card" aria-busy="true">
        <h2>Meetellen als vaste kosten</h2>
        <p className="muted">Laden…</p>
      </section>
    )
  }

  if (load.kind === 'error') {
    return (
      <section className="card">
        <h2>Meetellen als vaste kosten</h2>
        <p className="alert alert-error" role="alert">
          {load.message}
        </p>
        <button className="button button-secondary" type="button" onClick={reload}>
          Opnieuw proberen
        </button>
      </section>
    )
  }

  const { data } = load
  const { costs } = data
  const canWrite = data.can_write && data.supported

  return (
    <section className="card contract-costs" aria-labelledby="contract-costs-title">
      <h2 id="contract-costs-title">Meetellen als vaste kosten</h2>

      {data.needs_running_check && (
        <RunningCheck
          data={data}
          canWrite={canWrite}
          busy={busy}
          onAnswer={async (answer) => {
            const result = await write('running', (signal, choice) => contractCostsApi.running(contractId, answer, { choice, signal }), 'Opslaan is mislukt. Probeer het opnieuw.')
            if (result.kind === 'ok') {
              applied(result.value)
              setNotice(rejectedNotice(result.value, answer.running ? 'De kosten lopen door.' : `De kosten stoppen op ${formatDay(answer.stop_date ?? '')}.`))
            }
            return result
          }}
        />
      )}

      {notice && <NoticeView notice={notice} />}

      {!data.supported ? (
        <p className="alert alert-info">{UNSUPPORTED_TEXT}</p>
      ) : (
        <>
          {!data.can_write && (
            <div className="alert alert-info">
              <p>{purchaseNoticeText(READ_ONLY_TEXT, `${MOBILE_NOTICES.notInPlan} Je kunt je vaste kosten wel bekijken.`)}</p>
              <UpgradeLink />
            </div>
          )}

          {costs.last_error && (
            <p className="alert alert-warning" role="status">
              {lastErrorText(costs.last_error)}
            </p>
          )}

          {!costs.enabled && canWrite && (
            <EnableForm
              data={data}
              busy={busy !== null}
              onSubmit={async (input) => {
                const result = await write(
                  'enable',
                  (signal, choice) => contractCostsApi.update(contractId, { ...input, enabled: true }, { choice, signal }),
                  'Aanzetten is mislukt. Probeer het opnieuw.',
                )
                if (result.kind === 'ok') {
                  applied(result.value)
                  setNotice(enabledNotice(result.value))
                }
                return result
              }}
            />
          )}

          {!costs.enabled && !canWrite && <p className="muted">Dit contract telt niet mee als vaste kosten.</p>}

          {costs.enabled && (
            <EnabledView
              data={data}
              canWrite={canWrite}
              busy={busy}
              panel={panel}
              onPanel={(next) => {
                setPanel(next)
                setNotice(null)
              }}
              onAddAmount={async (row) => {
                const result = await write('amount', (signal) => contractCostsApi.addAmount(contractId, row, { signal }), 'Het nieuwe bedrag kon niet worden opgeslagen.')
                if (result.kind === 'ok') {
                  applied(result.value)
                  setPanel(null)
                  setNotice({ tone: 'success', text: `Nieuw bedrag vanaf ${formatDay(row.valid_from)} is opgeslagen.${unchangedSentence(result.value.unchanged_items)}` })
                }
                return result
              }}
              onSaveSettings={async (input) => {
                const result = await write('settings', (signal, choice) => contractCostsApi.update(contractId, input, { choice, signal }), 'Opslaan is mislukt. Probeer het opnieuw.')
                if (result.kind === 'ok') {
                  applied(result.value)
                  setPanel(null)
                  setNotice(rejectedNotice(result.value, 'De instellingen zijn opgeslagen.'))
                }
                return result
              }}
              onDeleteAmount={async (row) => {
                const result = await write('delete-preview', (signal) => contractCostsApi.deleteAmount(contractId, row.valid_from, { dryRun: true, signal }), 'Verwijderen is mislukt.')
                if (result.kind === 'ok') setDialog({ kind: 'delete-amount', row, preview: result.value })
                else if (result.kind === 'fields') setNotice({ tone: 'error', text: Object.values(result.fields).join(' ') })
              }}
              onDisable={() => setDialog({ kind: 'disable' })}
            />
          )}

          <CostItemsList items={data.items} />
        </>
      )}

      {dialog?.kind === 'after-end' && <AfterEndDialog info={dialog.info} onChoose={dialog.resolve} />}

      {dialog?.kind === 'delete-amount' && (
        <ConfirmDialog
          title="Bedragregel verwijderen?"
          confirmLabel="Ja, verwijderen"
          busy={busy === 'delete'}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            const row = dialog.row
            const result = await write('delete', (signal) => contractCostsApi.deleteAmount(contractId, row.valid_from, { signal }), 'Verwijderen is mislukt.')
            setDialog(null)
            if (result.kind === 'ok') {
              applied(result.value)
              setNotice({ tone: 'success', text: `Het bedrag vanaf ${formatDay(row.valid_from)} is verwijderd.${unchangedSentence(result.value.unchanged_items)}` })
            } else if (result.kind === 'fields') {
              setNotice({ tone: 'error', text: Object.values(result.fields).join(' ') })
            }
          }}
        >
          <p>
            Het bedrag van {formatCents(dialog.row.net_cents)} excl. btw {PERIOD_SUFFIX[dialog.row.period]} vanaf {formatDay(dialog.row.valid_from)} verdwijnt. Vanaf die datum geldt weer het bedrag ervoor.
          </p>
          <UnchangedList items={dialog.preview.unchanged_items} />
        </ConfirmDialog>
      )}

      {dialog?.kind === 'disable' && (
        <ConfirmDialog
          title="Vaste kosten uitzetten?"
          confirmLabel="Ja, uitzetten"
          busy={busy === 'disable'}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            const result = await write('disable', (signal) => contractCostsApi.update(contractId, { enabled: false }, { signal }), 'Uitzetten is mislukt.')
            setDialog(null)
            if (result.kind === 'ok') {
              applied(result.value)
              setNotice({ tone: 'success', text: 'De vaste kosten staan uit. Bestaande kostenposten blijven staan en tellen mee.' })
            }
          }}
        >
          <p>Er komen geen nieuwe kostenposten meer bij. Bestaande posten blijven staan en tellen mee. Zet je het later weer aan, dan worden gemiste weken niet ingehaald.</p>
        </ConfirmDialog>
      )}
    </section>
  )
}

/* -------------------------------------------------------------------------
 * Meldingen
 * ---------------------------------------------------------------------- */

function NoticeView({ notice }: { notice: WriteNotice }) {
  return (
    <div className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <p>{notice.text}</p>
      {notice.link && <Link to={notice.link.to}>{notice.link.label}</Link>}
      {notice.upgrade && <UpgradeLink />}
    </div>
  )
}

function unchangedSentence(items: ContractCostUnchanged[]): string {
  if (items.length === 0) return ''
  return items.length === 1
    ? ' De bestaande post van ' + weekLabel(items[0].week_key) + ' houdt zijn oude bedrag; pas die zo nodig aan in Kosten.'
    : ` ${items.length} bestaande posten houden hun oude bedrag; pas ze zo nodig aan in Kosten.`
}

/** Na aanzetten: automatisch bevestigd, of "Te bevestigen" met een link naar Kosten. */
function enabledNotice(data: ContractCosts): WriteNotice {
  const pending = data.items.filter((item) => item.status === 'pending')
  const week = data.costs.week ? ` Weekbedrag: ${formatCents(data.costs.week.gross_cents)} incl. btw.` : ''
  if (pending.length === 0) return { tone: 'success', text: `Dit contract telt nu mee als vaste kosten.${week}` }
  const overlap = pending.some((item) => item.cost_overlap)
  return {
    tone: 'warning',
    text: `Dit contract telt nu mee als vaste kosten. ${pending.length === 1 ? 'De kostenpost staat' : `${pending.length} kostenposten staan`} bij Te bevestigen.${overlap ? ` ${COST_OVERLAP_TEXT}` : ''}`,
    link: { to: costsWeekLink(pending[0].week_key), label: 'Naar Te bevestigen' },
  }
}

/** Uitkomst van rejected[]: per post nagaan of weigeren gelukt is. */
function rejectedNotice(data: ContractCosts, success: string): WriteNotice {
  const failed = data.rejected.filter((row) => row.status !== 'rejected')
  const done = data.rejected.length - failed.length
  const parts = [success]
  if (done > 0) parts.push(done === 1 ? '1 kostenpost is geweigerd.' : `${done} kostenposten zijn geweigerd.`)
  if (failed.length === 0) return { tone: 'success', text: parts.join(' ') }
  const weeks = new Map(data.items.map((item) => [item.id, item.week_key]))
  const details = failed.map((row) => `${weeks.has(row.id) ? weekLabel(weeks.get(row.id)!) : `post ${row.id}`}: ${rejectErrorText(row.error)}`)
  parts.push(`Niet geweigerd: ${details.join('; ')}. Weiger ${failed.length === 1 ? 'deze post' : 'deze posten'} zo nodig in Kosten.`)
  return { tone: 'warning', text: parts.join(' '), link: { to: '/kosten', label: 'Naar Kosten' } }
}

/* -------------------------------------------------------------------------
 * Bedragvelden (aanzetten en "Nieuw bedrag vanaf")
 * ---------------------------------------------------------------------- */

interface AmountValues {
  valid_from: string
  period: ContractCostPeriod
  net: string
  rate: number | null
  /** Opgeslagen btw-bedrag dat bij geen 0/9/21% past: blijft ongewijzigd tot bedrag of btw-knop verandert. */
  fixedVat: number | null
}

function amountValues(row: ContractCostAmount | undefined, today: string): AmountValues {
  if (!row) return { valid_from: today, period: 'month', net: '', rate: 21, fixedVat: null }
  const rate = VAT_RATES.slice().reverse().find((r) => vatCents(row.net_cents, r) === row.vat_cents) ?? null
  return { valid_from: row.valid_from, period: row.period, net: centsToInput(row.net_cents), rate, fixedVat: rate === null ? row.vat_cents : null }
}

/** De bedragregel, of fouten per veld. */
function parseAmount(values: AmountValues): { row: ContractCostAmount | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  if (!values.valid_from) errors.valid_from = 'Kies een ingangsdatum.'
  const net = parseEuroCents(values.net)
  if (!net.ok) errors.net = net.error
  else if (net.cents <= 0) errors.net = 'Het bedrag excl. btw moet hoger zijn dan 0.'
  if (values.rate === null && values.fixedVat === null) errors.vat = 'Kies 0%, 9% of 21% btw.'
  if (Object.keys(errors).length > 0 || !net.ok) return { row: null, errors }
  // Btw in hele centen (half naar boven); een opgeslagen afwijkend bedrag blijft zoals het is.
  const vat = values.rate !== null ? vatCents(net.cents, values.rate) : (values.fixedVat ?? 0)
  return { row: { valid_from: values.valid_from, period: values.period, net_cents: net.cents, vat_cents: vat }, errors }
}

function AmountFields({
  values,
  periods,
  errors,
  onChange,
  dateLabel,
  minDate,
}: {
  values: AmountValues
  periods: ContractCostPeriod[]
  errors: Record<string, string>
  onChange: (next: Partial<AmountValues>) => void
  dateLabel: string
  minDate?: string
}) {
  return (
    <div className="form-grid">
      <label className="field">
        <span>Bedrag excl. btw</span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          name="net"
          placeholder="0,00"
          value={values.net}
          onChange={(e) => onChange(values.fixedVat !== null ? { net: e.target.value, fixedVat: null } : { net: e.target.value })}
          aria-invalid={errors.net ? true : undefined}
        />
        <FieldError message={errors.net} />
      </label>

      <div className="field">
        <span id="contract-vat-label">Btw</span>
        <div className="cost-vat-rates" role="group" aria-labelledby="contract-vat-label">
          {VAT_RATES.map((rate) => (
            <button
              key={rate}
              type="button"
              className={`button button-secondary button-small${values.rate === rate ? ' active' : ''}`}
              aria-pressed={values.rate === rate}
              onClick={() => onChange({ rate, fixedVat: null })}
            >
              {rate}%
            </button>
          ))}
        </div>
        {values.fixedVat !== null && <small className="field-hint">Opgeslagen btw: {formatCents(values.fixedVat)}. Kies een percentage om dat te wijzigen.</small>}
        <FieldError message={errors.vat} />
      </div>

      <label className="field">
        <span>Periode</span>
        <select name="period" value={values.period} onChange={(e) => onChange({ period: e.target.value as ContractCostPeriod })} aria-invalid={errors.period ? true : undefined}>
          {periods.map((period) => (
            <option key={period} value={period}>
              {PERIOD_LABELS[period]}
            </option>
          ))}
        </select>
        <FieldError message={errors.period} />
      </label>

      <label className="field">
        <span>{dateLabel}</span>
        <input type="date" name="valid_from" value={values.valid_from} min={minDate} onChange={(e) => onChange({ valid_from: e.target.value })} aria-invalid={errors.valid_from ? true : undefined} />
        <FieldError message={errors.valid_from} />
      </label>
    </div>
  )
}

/** Weekbedrag van de server (dry_run), met wat er tijdens het rekenen gebeurt. */
function WeekPreview({ state, label = 'Weekbedrag' }: { state: DryRunState; label?: string }) {
  let body: ReactNode = '–'
  if (state.kind === 'loading') body = 'Berekenen…'
  if (state.kind === 'ok') body = <WeekAmount week={state.data.costs.week} />
  return (
    <div className="cost-total" aria-live="polite">
      <span>{label}</span>
      <strong>{body}</strong>
    </div>
  )
}

function WeekAmount({ week }: { week: ContractCostWeek | null }) {
  if (!week) return <>Geen weekbedrag</>
  return (
    <>
      {formatCents(week.gross_cents)} per week incl. btw
      <small className="muted contract-costs-week-sub">
        {formatCents(week.net_cents)} excl. btw · {weekLabel(week.week_key)}
        {week.partial ? ` · ${week.days} ${week.days === 1 ? 'dag' : 'dagen'}` : ''}
      </small>
    </>
  )
}

/** Fouten van een dry run bij de velden; een fout zonder veld (zoals 409) als melding. */
function dryRunErrors(state: DryRunState, known: readonly string[]): Record<string, string> {
  if (state.kind !== 'error') return {}
  if (state.afterEnd) {
    const count = state.afterEnd.items.length
    return { stop_date: `Er ${count === 1 ? 'staat al 1 kostenpost' : `staan al ${count} kostenposten`} met dagen na deze datum. Bij opslaan kies je wat ermee gebeurt.` }
  }
  if (Object.keys(state.fields).length > 0) return mapContractFields(state.fields, known)
  return { form: state.message }
}

/* -------------------------------------------------------------------------
 * Aanzetten
 * ---------------------------------------------------------------------- */

const ENABLE_FIELDS = ['category', 'supplier', 'net', 'vat', 'period', 'valid_from', 'stop_date', 'auto_confirm'] as const

interface EnableInput {
  category: ContractCostCategory
  supplier: string
  auto_confirm: boolean
  stop_date: string
  amount: ContractCostAmount
}

function EnableForm({ data, busy, onSubmit }: { data: ContractCosts; busy: boolean; onSubmit: (input: EnableInput) => Promise<WriteResult<ContractCosts>> }) {
  const { costs } = data
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<ContractCostCategory>(isContractCostCategory(costs.category) && costs.category ? costs.category : data.default_category)
  const [supplier, setSupplier] = useState(costs.supplier)
  const [autoConfirm, setAutoConfirm] = useState(costs.auto_confirm)
  const [stopDate, setStopDate] = useState(costs.stop_date ?? '')
  const [amount, setAmount] = useState<AmountValues>(() => amountValues(costs.amounts[costs.amounts.length - 1], data.today))
  const [errors, setErrors] = useState<Record<string, string>>({})

  const parsed = parseAmount(amount)
  // Leverancier leeg: zonder "enabled", anders geeft de server 400 en is er geen weekbedrag.
  // Leverancier ingevuld: met "enabled" en leverancier, zodat de dry run dezelfde controles doet
  // als het echte aanzetten. Een dry run maakt geen posten, dus cost_overlap en contract_overlap
  // komen in geen van beide gevallen terug (die ontstaan pas bij het echte aanmaken).
  const supplierFilled = supplier.trim() !== ''
  const previewKey = open && parsed.row ? JSON.stringify({ category, stopDate, row: parsed.row, supplier: supplierFilled ? supplier.trim() : null }) : null
  const preview = useDryRun(previewKey, (signal) =>
    contractCostsApi.update(
      data.contract_id,
      { category, stop_date: stopDate, amount: parsed.row!, ...(supplierFilled ? { enabled: true, supplier } : {}) },
      { dryRun: true, signal },
    ),
  )
  const previewErrors = dryRunErrors(preview, ENABLE_FIELDS)
  const shown = { ...previewErrors, ...errors }

  const clear = (...fields: string[]) =>
    setErrors((current) => {
      const next = { ...current }
      fields.forEach((field) => delete next[field])
      delete next.form
      return next
    })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const found: Record<string, string> = { ...parsed.errors }
    if (!supplier.trim()) found.supplier = 'Vul de leverancier in. Die is nodig om dubbel tellen te herkennen.'
    setErrors(found)
    if (Object.keys(found).length > 0 || !parsed.row) return
    const result = await onSubmit({ category, supplier, auto_confirm: autoConfirm, stop_date: stopDate, amount: parsed.row })
    if (result.kind === 'fields') setErrors(mapContractFields(result.fields, ENABLE_FIELDS))
  }

  if (!open) {
    return (
      <div className="stack">
        <p className="muted">Laat dit contract elke week een kostenpost maken, bijvoorbeeld voor huur, energie of een abonnement.</p>
        <div className="button-row">
          <button className="button button-primary" type="button" onClick={() => setOpen(true)}>
            Meetellen als vaste kosten
          </button>
        </div>
      </div>
    )
  }

  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate aria-label="Vaste kosten aanzetten">
      <div className="form-grid">
        <label className="field">
          <span>Kostensoort</span>
          <select
            name="category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as ContractCostCategory)
              clear('category')
            }}
            aria-invalid={shown.category ? true : undefined}
          >
            {data.categories.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
          <FieldError message={shown.category} />
        </label>

        <label className="field">
          <span>Leverancier</span>
          <input
            type="text"
            name="supplier"
            maxLength={190}
            autoComplete="off"
            value={supplier}
            onChange={(e) => {
              setSupplier(e.target.value)
              clear('supplier')
            }}
            aria-invalid={shown.supplier ? true : undefined}
          />
          <small className="field-hint">Nodig om dubbel tellen met losse kosten te herkennen.</small>
          <FieldError message={shown.supplier} />
        </label>
      </div>

      <AmountFields
        values={amount}
        periods={data.periods}
        errors={shown}
        dateLabel="Ingangsdatum"
        onChange={(next) => {
          setAmount((current) => ({ ...current, ...next }))
          clear(...Object.keys(next).map((key) => (key === 'rate' ? 'vat' : key)))
        }}
      />

      <label className="field">
        <span>Kosten stoppen op (optioneel)</span>
        <input
          type="date"
          name="stop_date"
          value={stopDate}
          min={amount.valid_from || undefined}
          onChange={(e) => {
            setStopDate(e.target.value)
            clear('stop_date')
          }}
          aria-invalid={shown.stop_date ? true : undefined}
        />
        <small className="field-hint">{STOP_DATE_HINT}</small>
        <FieldError message={shown.stop_date} />
      </label>

      <label className="checkbox">
        <input type="checkbox" name="auto_confirm" checked={autoConfirm} onChange={(e) => setAutoConfirm(e.target.checked)} />
        <span>Automatisch bevestigen</span>
      </label>
      <small className="field-hint">{AUTO_CONFIRM_HINT}</small>

      <WeekPreview state={preview} />
      {shown.form && (
        <p className="alert alert-error" role="alert">
          {shown.form}
        </p>
      )}

      <div className="button-row">
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Opslaan…' : 'Aanzetten'}
        </button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => setOpen(false)}>
          Annuleren
        </button>
      </div>
    </form>
  )
}

/* -------------------------------------------------------------------------
 * Aan: overzicht, nieuw bedrag, instellingen
 * ---------------------------------------------------------------------- */

interface SettingsInput {
  category: ContractCostCategory
  auto_confirm: boolean
  stop_date: string
}

function EnabledView({
  data,
  canWrite,
  busy,
  panel,
  onPanel,
  onAddAmount,
  onSaveSettings,
  onDeleteAmount,
  onDisable,
}: {
  data: ContractCosts
  canWrite: boolean
  busy: string | null
  panel: Panel
  onPanel: (panel: Panel) => void
  onAddAmount: (row: ContractCostAmount) => Promise<WriteResult<ContractCosts>>
  onSaveSettings: (input: SettingsInput) => Promise<WriteResult<ContractCosts>>
  onDeleteAmount: (row: ContractCostAmount) => Promise<void>
  onDisable: () => void
}) {
  const { costs } = data
  const amounts = [...costs.amounts].sort((a, b) => b.valid_from.localeCompare(a.valid_from))
  const stopped = costs.stop_date !== null && costs.stop_date < data.today

  return (
    <div className="stack">
      <div className="cost-total">
        <span>Weekbedrag</span>
        <strong>{costs.week ? <WeekAmount week={costs.week} /> : stopped ? 'Geen: de kosten zijn gestopt' : 'Geen weekbedrag'}</strong>
      </div>

      <dl className="details">
        <div>
          <dt>Kostensoort</dt>
          <dd>{costs.category ? CATEGORY_LABELS[costs.category] : '–'}</dd>
        </div>
        <div>
          <dt>Leverancier</dt>
          <dd>{costs.supplier || '–'}</dd>
        </div>
        <div>
          <dt>Automatisch bevestigen</dt>
          <dd>{costs.auto_confirm ? 'Aan' : 'Uit'}</dd>
        </div>
        <div>
          <dt>Ingangsdatum</dt>
          <dd>{costs.start_date ? formatDay(costs.start_date) : '–'}</dd>
        </div>
        <div>
          <dt>Kosten stoppen op</dt>
          <dd>{costs.stop_date ? formatDay(costs.stop_date) : 'Niet ingesteld'}</dd>
        </div>
      </dl>

      <div>
        <h3>Bedragen</h3>
        <ul className="stack contract-costs-amounts">
          {amounts.map((row) => (
            <li key={row.valid_from} className="contract-costs-amount">
              <span>
                Vanaf {formatDay(row.valid_from)}: <strong>{formatCents(row.net_cents)}</strong> excl. btw {PERIOD_SUFFIX[row.period]}
                <small className="muted"> + {formatCents(row.vat_cents)} btw</small>
              </span>
              {canWrite && amounts.length > 1 && (
                <button className="button button-link button-small" type="button" disabled={busy !== null} onClick={() => void onDeleteAmount(row)}>
                  Verwijderen
                </button>
              )}
            </li>
          ))}
        </ul>
        {canWrite && amounts.length === 1 && <small className="field-hint">De laatste bedragregel kan niet weg. Zet de vaste kosten uit als ze niet meer gelden.</small>}
      </div>

      {canWrite && panel === null && (
        <div className="button-row">
          <button className="button button-secondary" type="button" disabled={busy !== null} onClick={() => onPanel('amount')}>
            Nieuw bedrag vanaf
          </button>
          <button className="button button-secondary" type="button" disabled={busy !== null} onClick={() => onPanel('settings')}>
            Instellingen wijzigen
          </button>
          <button className="button button-link" type="button" disabled={busy !== null} onClick={onDisable}>
            Uitzetten
          </button>
        </div>
      )}

      {canWrite && panel === 'amount' && <NewAmountForm data={data} busy={busy !== null} onSubmit={onAddAmount} onCancel={() => onPanel(null)} />}
      {canWrite && panel === 'settings' && <SettingsForm data={data} busy={busy !== null} onSubmit={onSaveSettings} onCancel={() => onPanel(null)} />}
    </div>
  )
}

const AMOUNT_FIELDS = ['net', 'vat', 'period', 'valid_from'] as const

function NewAmountForm({
  data,
  busy,
  onSubmit,
  onCancel,
}: {
  data: ContractCosts
  busy: boolean
  onSubmit: (row: ContractCostAmount) => Promise<WriteResult<ContractCosts>>
  onCancel: () => void
}) {
  const last = data.costs.amounts[data.costs.amounts.length - 1]
  const [values, setValues] = useState<AmountValues>(() => {
    const base = amountValues(last, data.today)
    return { ...base, net: '', valid_from: data.today, rate: base.rate ?? 21, fixedVat: null }
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const parsed = parseAmount(values)
  const previewKey = parsed.row ? JSON.stringify(parsed.row) : null
  const preview = useDryRun(previewKey, (signal) => contractCostsApi.addAmount(data.contract_id, parsed.row!, { dryRun: true, signal }))
  const shown = { ...dryRunErrors(preview, AMOUNT_FIELDS), ...errors }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setErrors(parsed.errors)
    if (!parsed.row) return
    const result = await onSubmit(parsed.row)
    if (result.kind === 'fields') setErrors(mapContractFields(result.fields, AMOUNT_FIELDS))
  }

  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate aria-label="Nieuw bedrag vanaf">
      <h3>Nieuw bedrag vanaf</h3>
      <AmountFields
        values={values}
        periods={data.periods}
        errors={shown}
        dateLabel="Geldt vanaf"
        minDate={data.costs.start_date ?? undefined}
        onChange={(next) => {
          setValues((current) => ({ ...current, ...next }))
          setErrors({})
        }}
      />
      <WeekPreview state={preview} label="Nieuw weekbedrag" />
      {preview.kind === 'ok' && <UnchangedList items={preview.data.unchanged_items} />}
      {shown.form && (
        <p className="alert alert-error" role="alert">
          {shown.form}
        </p>
      )}
      <div className="button-row">
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Opslaan…' : 'Bedrag opslaan'}
        </button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>
          Annuleren
        </button>
      </div>
    </form>
  )
}

const SETTINGS_FIELDS = ['category', 'stop_date', 'auto_confirm'] as const

function SettingsForm({ data, busy, onSubmit, onCancel }: { data: ContractCosts; busy: boolean; onSubmit: (input: SettingsInput) => Promise<WriteResult<ContractCosts>>; onCancel: () => void }) {
  const { costs } = data
  const [category, setCategory] = useState<ContractCostCategory>(costs.category || data.default_category)
  const [autoConfirm, setAutoConfirm] = useState(costs.auto_confirm)
  const [stopDate, setStopDate] = useState(costs.stop_date ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  // Alleen een gewijzigde stopdatum vraagt een voorbeeld: daar hangt het weekbedrag en de 409 van af.
  const stopChanged = stopDate !== (costs.stop_date ?? '')
  const previewKey = stopChanged ? JSON.stringify({ stopDate }) : null
  const preview = useDryRun(previewKey, (signal) => contractCostsApi.update(data.contract_id, { stop_date: stopDate }, { dryRun: true, signal }))
  const shown = { ...dryRunErrors(preview, SETTINGS_FIELDS), ...errors }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setErrors({})
    const result = await onSubmit({ category, auto_confirm: autoConfirm, stop_date: stopDate })
    if (result.kind === 'fields') setErrors(mapContractFields(result.fields, SETTINGS_FIELDS))
  }

  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate aria-label="Instellingen vaste kosten">
      <h3>Instellingen</h3>
      <label className="field">
        <span>Kostensoort</span>
        <select name="category" value={category} onChange={(e) => setCategory(e.target.value as ContractCostCategory)}>
          {data.categories.map((value) => (
            <option key={value} value={value}>
              {CATEGORY_LABELS[value]}
            </option>
          ))}
        </select>
        <FieldError message={shown.category} />
      </label>

      <label className="field">
        <span>Kosten stoppen op (optioneel)</span>
        <input type="date" name="stop_date" value={stopDate} min={costs.start_date ?? undefined} onChange={(e) => setStopDate(e.target.value)} aria-invalid={shown.stop_date ? true : undefined} />
        <small className="field-hint">{STOP_DATE_HINT}</small>
        <FieldError message={shown.stop_date} />
      </label>
      {stopChanged && <WeekPreview state={preview} />}

      <label className="checkbox">
        <input type="checkbox" name="auto_confirm" checked={autoConfirm} onChange={(e) => setAutoConfirm(e.target.checked)} />
        <span>Automatisch bevestigen</span>
      </label>
      <small className="field-hint">{AUTO_CONFIRM_HINT}</small>

      {shown.form && (
        <p className="alert alert-error" role="alert">
          {shown.form}
        </p>
      )}
      <div className="button-row">
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? 'Opslaan…' : 'Opslaan'}
        </button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>
          Annuleren
        </button>
      </div>
    </form>
  )
}

/** Posten die hun oude bedrag houden (unchanged_items). */
function UnchangedList({ items }: { items: ContractCostUnchanged[] }) {
  if (items.length === 0) return null
  return (
    <div className="alert alert-info">
      <p>
        {items.length === 1 ? 'Deze bestaande kostenpost houdt' : 'Deze bestaande kostenposten houden'} {items.length === 1 ? 'zijn' : 'hun'} oude bedrag. Wil je dat aanpassen, doe dat dan in Kosten.
      </p>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <Link to={costsWeekLink(item.week_key, item.status)}>{weekLabel(item.week_key)}</Link>: {formatCents(item.net_cents)} excl. btw ({STATUS_LABELS[item.status] ?? item.status})
          </li>
        ))}
      </ul>
    </div>
  )
}

/* -------------------------------------------------------------------------
 * Laatste posten
 * ---------------------------------------------------------------------- */

function CostItemsList({ items }: { items: CostItem[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <h3>Laatste kostenposten</h3>
      <ul className="stack contract-costs-items">
        {items.map((item) => (
          <li key={item.id} className="contract-costs-item">
            <span>
              <Link to={costsWeekLink(item.week_key, item.status)}>{weekLabel(item.week_key)}</Link>
              <small className="muted"> · {formatDay(item.cost_date)}</small>
            </span>
            <span className="contract-row-badges">
              {item.status === 'pending' && <span className="badge tone-orange">Te bevestigen</span>}
              {item.status === 'confirmed' && <span className="badge tone-green">{item.auto_confirmed ? 'Automatisch bevestigd' : 'Bevestigd'}</span>}
              {item.status === 'rejected' && <span className="badge tone-neutral">Geweigerd</span>}
              <strong>{formatCents(item.gross_cents)}</strong>
            </span>
            {/* counts is hier null (onbekend): dus geen "Telt niet mee". */}
            {item.status === 'pending' && item.cost_overlap && <small className="alert alert-warning small">{COST_OVERLAP_TEXT}</small>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/* -------------------------------------------------------------------------
 * Loopt het contract nog?
 * ---------------------------------------------------------------------- */

function RunningCheck({
  data,
  canWrite,
  busy,
  onAnswer,
}: {
  data: ContractCosts
  canWrite: boolean
  busy: string | null
  onAnswer: (answer: { running: boolean; end_date?: string; stop_date?: string }) => Promise<WriteResult<ContractCosts>>
}) {
  const [choice, setChoice] = useState<'yes' | 'no' | null>(null)
  const [endDate, setEndDate] = useState('')
  const [stopDate, setStopDate] = useState(data.contract_end_date ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const working = busy !== null

  const send = async (answer: { running: boolean; end_date?: string; stop_date?: string }) => {
    if (working) return
    setErrors({})
    const result = await onAnswer(answer)
    if (result.kind === 'fields') setErrors(mapContractFields(result.fields, ['end_date', 'stop_date']))
  }

  return (
    <div className="alert alert-warning contract-running" role="region" aria-label="Loopt dit contract nog?">
      <p>
        <strong>Loopt dit contract nog?</strong> De contracteinddatum ({data.contract_end_date ? formatDay(data.contract_end_date) : 'onbekend'}) is voorbij, maar de vaste kosten lopen nog door.
      </p>
      {!canWrite && <p>Pas zo nodig de contracteinddatum aan bij de contractgegevens.</p>}
      {canWrite && choice === null && (
        <div className="button-row">
          <button className="button button-primary button-small" type="button" disabled={working} onClick={() => setChoice('yes')}>
            Ja, het loopt nog
          </button>
          <button className="button button-secondary button-small" type="button" disabled={working} onClick={() => setChoice('no')}>
            Nee, het is gestopt
          </button>
        </div>
      )}
      {canWrite && choice === 'yes' && (
        <form className="form" noValidate onSubmit={(e) => (e.preventDefault(), void send({ running: true, end_date: endDate }))}>
          <label className="field">
            <span>Nieuwe contracteinddatum (optioneel)</span>
            <input type="date" name="end_date" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-invalid={errors.end_date ? true : undefined} />
            <small className="field-hint">De kosten lopen door. Laat leeg als er geen nieuwe einddatum is.</small>
            <FieldError message={errors.end_date} />
          </label>
          {errors.form && <FieldError message={errors.form} />}
          <div className="button-row">
            <button className="button button-primary button-small" type="submit" disabled={working}>
              {busy === 'running' ? 'Opslaan…' : 'Opslaan'}
            </button>
            <button className="button button-link button-small" type="button" disabled={working} onClick={() => setChoice(null)}>
              Terug
            </button>
          </div>
        </form>
      )}
      {canWrite && choice === 'no' && (
        <form className="form" noValidate onSubmit={(e) => (e.preventDefault(), void send({ running: false, stop_date: stopDate }))}>
          <label className="field">
            <span>Kosten stoppen op</span>
            <input type="date" name="stop_date" value={stopDate} onChange={(e) => setStopDate(e.target.value)} aria-invalid={errors.stop_date ? true : undefined} />
            <small className="field-hint">{STOP_DATE_HINT}</small>
            <FieldError message={errors.stop_date} />
          </label>
          {errors.form && <FieldError message={errors.form} />}
          <div className="button-row">
            <button className="button button-primary button-small" type="submit" disabled={working}>
              {busy === 'running' ? 'Opslaan…' : 'Kosten stoppen'}
            </button>
            <button className="button button-link button-small" type="button" disabled={working} onClick={() => setChoice(null)}>
              Terug
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------
 * Dialogen
 * ---------------------------------------------------------------------- */

/** 409 hw_contract_costs_after_end: alles laten staan, of gekozen hele weken weigeren. */
export function AfterEndDialog({ info, onChoose }: { info: AfterEnd; onChoose: (choice: AfterEndChoice | null) => void }) {
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const keepButton = useRef<HTMLButtonElement>(null)
  const full = useMemo(() => info.items.filter((item) => !item.partial), [info.items])

  useEffect(() => {
    keepButton.current?.focus()
  }, [])

  const toggle = (id: number) =>
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onChoose(null)
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog dialog-scroll" role="dialog" aria-modal="true" aria-labelledby="after-end-title">
        <h2 id="after-end-title">Er staan al kostenposten na {formatDay(info.stop_date)}</h2>
        <p>Kies wat er met deze posten gebeurt. Laat je ze staan, dan blijven ze meetellen.</p>
        <ul className="stack">
          {info.items.map((item) =>
            item.partial ? (
              <li key={item.id} className="after-end-item">
                <strong>{weekLabel(item.week_key)}</strong> ({STATUS_LABELS[item.status] ?? item.status}): nu {formatCents(item.net_cents)}, voorgesteld {formatCents(item.proposed_net_cents)} excl. btw.
                <small className="muted">
                  {' '}
                  Deze week loopt deels door tot de stopdatum en kan hier niet geweigerd worden.{' '}
                  {item.status === 'confirmed' ? 'Heropen de post in Kosten, pas het bedrag aan en bevestig hem opnieuw.' : 'Pas het bedrag aan in Kosten en bevestig de post.'}
                </small>{' '}
                <Link to={costsWeekLink(item.week_key, item.status)}>Naar {weekLabel(item.week_key)} in Kosten</Link>
              </li>
            ) : (
              <li key={item.id}>
                <label className="checkbox">
                  <input type="checkbox" checked={picked.has(item.id)} onChange={() => toggle(item.id)} />
                  <span>
                    {weekLabel(item.week_key)} ({STATUS_LABELS[item.status] ?? item.status}): {formatCents(item.net_cents)} excl. btw
                  </span>
                </label>
              </li>
            ),
          )}
        </ul>
        <div className="stack">
          <button ref={keepButton} className="button button-primary" type="button" onClick={() => onChoose({ after_end: 'keep' })}>
            Alles laten staan
          </button>
          {full.length > 0 && (
            <button className="button button-danger" type="button" disabled={picked.size === 0} onClick={() => onChoose({ after_end: 'reject', reject_ids: [...picked] })}>
              {picked.size === 0 ? 'Gekozen posten weigeren' : `${picked.size} ${picked.size === 1 ? 'post' : 'posten'} weigeren`}
            </button>
          )}
          <button className="button button-secondary" type="button" onClick={() => onChoose(null)}>
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}

function ConfirmDialog({
  title,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
  children,
}: {
  title: string
  confirmLabel: string
  busy: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
  children: ReactNode
}) {
  const cancelButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancelButton.current?.focus()
  }, [])
  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && !busy && onCancel()}>
      <div className="dialog dialog-scroll" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        {children}
        <div className="stack">
          <button className="button button-danger" type="button" disabled={busy} onClick={() => void onConfirm()}>
            {busy ? 'Bezig…' : confirmLabel}
          </button>
          <button ref={cancelButton} className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}
