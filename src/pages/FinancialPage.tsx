import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  COST_FIELDS,
  REVENUE_FIELDS,
  financialApi,
  financialDuplicate,
  type AmountField,
  type CostField,
  type DailyRegistration,
  type DuplicateAction,
  type FinancialDuplicate,
  type FinancialInput,
  type FinancialMode,
  type FinancialOverview,
  type FinancialPreview,
  type WeekRegistration,
} from '../api/financial'
import { isApiError } from '../api/http'
import { FieldError } from '../components/FieldError'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { formatDay, formatEuro, formatPercent } from '../lib/format'
import { UpgradeLink } from '../components/UpgradeLink'
import { purchaseErrorText } from '../native/purchaseLinks'

/** Zo lang na de laatste toetsaanslag rekent de server de invoer door. */
export const PREVIEW_DEBOUNCE_MS = 400

const LABELS: Record<AmountField, string> = {
  omzet_0_btw: 'Omzet 0% btw',
  omzet_9_btw: 'Omzet 9% btw',
  omzet_21_btw: 'Omzet 21% btw',
  inkoopkosten: 'Inkoopkosten',
  personeelskosten: 'Personeelskosten',
  huurkosten: 'Huurkosten',
  overige_kosten: 'Overige kosten',
}

const VAT_PARTS: Array<[keyof DailyRegistration, string]> = [
  ['omzet_0_btw_inclusief', '0%'],
  ['omzet_9_btw_inclusief', '9%'],
  ['omzet_21_btw_inclusief', '21%'],
]

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; overview: FinancialOverview }

type Preview =
  | { kind: 'idle' }
  | { kind: 'loading'; last?: FinancialPreview }
  | { kind: 'ready'; data: FinancialPreview }
  | { kind: 'error' }

type Notice = { tone: 'success' | 'error'; text: string; upgrade?: boolean }

type Amounts = Partial<Record<AmountField, string>>

/** Een kopie van de veldfouten zonder dit veld. */
function withoutField(errors: Record<string, string>, field: string): Record<string, string> {
  if (!(field in errors)) return errors
  const next = { ...errors }
  delete next[field]
  return next
}

function fieldsFor(mode: FinancialMode): readonly AmountField[] {
  return mode === 'daily' ? REVENUE_FIELDS : COST_FIELDS
}

const SHORT_COST_LABELS: Record<CostField, string> = {
  inkoopkosten: 'inkoop',
  personeelskosten: 'personeel',
  huurkosten: 'huur',
  overige_kosten: 'overig',
}

/** Maandag van de week van een datum (YYYY-MM-DD), zoals start_date in GET /financial. */
function mondayOf(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return ''
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (Number.isNaN(day.getTime())) return ''
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  return day.toISOString().slice(0, 10)
}

/** Een opgeslagen bedrag als invoertekst met komma; 0 wordt een leeg veld. */
function amountInput(value: number): string {
  return Number.isFinite(value) && value !== 0 ? String(value).replace('.', ',') : ''
}

export function FinancialPage() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [mode, setMode] = useState<FinancialMode>('daily')
  const [date, setDate] = useState('')
  const [amounts, setAmounts] = useState<Amounts>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<Notice | null>(null)
  const [saving, setSaving] = useState(false)
  const [duplicate, setDuplicate] = useState<FinancialDuplicate | null>(null)
  const [preview, setPreview] = useState<Preview>({ kind: 'idle' })
  /** Keuze optellen/vervangen bij weekkosten voor een week met opgeslagen kosten. */
  const [askWeekCosts, setAskWeekCosts] = useState(false)
  /** De opgeslagen weekbedragen staan in het formulier; opslaan vervangt ze. */
  const [editingWeekCosts, setEditingWeekCosts] = useState(false)

  const overview = load.kind === 'ready' ? load.overview : null
  const canUseWeekly = overview?.can_use_weekly === true
  const weekStart = mode === 'weekly' ? mondayOf(date) : ''
  const savedWeekCosts = (weekStart && overview?.weeks.find((week) => week.start_date === weekStart)?.costs) || null
  // Zolang er opgeslagen kosten zijn en de gebruiker ze niet wijzigt, telt nieuwe invoer op.
  const addsToWeek = savedWeekCosts !== null && !editingWeekCosts

  useEffect(() => {
    const controller = new AbortController()
    setLoad((prev) => (prev.kind === 'ready' ? prev : { kind: 'loading' }))

    financialApi
      .overview(controller.signal)
      .then((data) => {
        setLoad({ kind: 'ready', overview: data })
        setDate((current) => current || data.today)
        if (!data.can_use_weekly) setMode('daily')
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De invoer kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  const hasInput = fieldsFor(mode).some((field) => (amounts[field] ?? '').trim() !== '')
  const ready = load.kind === 'ready'

  // Live doorrekening: pas na een korte pauze, en een oudere vraag wordt afgebroken.
  useEffect(() => {
    if (!ready || !date || !hasInput) {
      setPreview({ kind: 'idle' })
      return
    }
    const controller = new AbortController()
    setPreview((prev) => ({ kind: 'loading', last: prev.kind === 'ready' ? prev.data : prev.kind === 'loading' ? prev.last : undefined }))
    const timer = window.setTimeout(() => {
      financialApi
        .preview({ mode, date, amounts }, controller.signal, addsToWeek ? 'add' : undefined)
        .then((data) => setPreview({ kind: 'ready', data }))
        .catch((err: unknown) => {
          if (controller.signal.aborted) return
          if (isApiError(err) && err.status === 401) return
          setPreview({ kind: 'error' })
        })
    }, PREVIEW_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [ready, mode, date, amounts, hasInput, reloadKey, addsToWeek])

  const save = useCallback(
    async (action?: DuplicateAction) => {
      const input: FinancialInput = { mode, date, amounts }
      setSaving(true)
      setNotice(null)
      setFieldErrors({})
      try {
        const result = await financialApi.save(input, action)
        setDuplicate(null)
        setAskWeekCosts(false)
        setEditingWeekCosts(false)
        setNotice({ tone: 'success', text: result.message })
        // Net als de website: na opslaan lege velden. Bij weekkosten blijft de
        // week staan en zie je de opgeslagen kosten boven de velden, zodat een
        // volgende aankoop meteen kan worden opgeteld zonder dubbel te tellen.
        setAmounts({})
        setReloadKey((k) => k + 1)
      } catch (err) {
        setAskWeekCosts(false)
        const dup = financialDuplicate(err)
        if (dup) {
          setDuplicate(dup)
          return
        }
        setDuplicate(null)
        if (isApiError(err) && err.status === 401) return
        if (isApiError(err)) {
          setFieldErrors(err.fields ?? {})
          setNotice({ tone: 'error', text: purchaseErrorText(err.code, err.message), upgrade: err.code === 'hw_financial_feature_required' })
          // Bij vervangen/verwijderen die niets vond, is de lijst verouderd.
          if (err.status === 404) setReloadKey((k) => k + 1)
        } else {
          setNotice({ tone: 'error', text: 'Opslaan is mislukt. Probeer het opnieuw.' })
        }
      } finally {
        setSaving(false)
      }
    },
    [mode, date, amounts],
  )

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    if (mode === 'weekly' && editingWeekCosts) {
      void save('replace')
      return
    }
    if (mode === 'weekly' && addsToWeek) {
      setAskWeekCosts(true)
      return
    }
    void save()
  }

  /** Bij een andere week of soort invoer: de opgeslagen bedragen niet meenemen. */
  const stopEditingWeekCosts = () => {
    if (!editingWeekCosts) return
    setEditingWeekCosts(false)
    setAmounts({})
  }

  const startEditingWeekCosts = () => {
    if (!savedWeekCosts) return
    const next: Amounts = {}
    for (const field of COST_FIELDS) next[field] = amountInput(savedWeekCosts[field])
    setAmounts(next)
    setEditingWeekCosts(true)
    setFieldErrors({})
  }

  const switchMode = (next: FinancialMode) => {
    if (next === 'weekly' && !canUseWeekly) return
    if (next !== mode) stopEditingWeekCosts()
    setMode(next)
    setFieldErrors({})
    setNotice(null)
  }

  const setAmount = (field: AmountField, value: string) => {
    setAmounts((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => withoutField(current, field))
  }

  if (load.kind === 'loading') {
    return (
      <main className="content">
        <FullPageSpinner label="Invoer laden…" />
      </main>
    )
  }

  if (load.kind === 'error') {
    return (
      <main className="content">
        <section className="card">
          <p className="alert alert-error" role="alert">
            {load.message}
          </p>
          <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const data = load.overview
  const existingDay = mode === 'daily' ? data.daily.find((day) => day.date === date) : undefined
  const previewData = preview.kind === 'ready' ? preview.data : preview.kind === 'loading' ? preview.last : undefined
  const previewFields = previewData?.fields ?? {}

  return (
    <main className="content">
      <div className="page-header">
        <h1>Financiële invoer</h1>
      </div>

      <section className="card">
        <form className="form" onSubmit={onSubmit} noValidate>
          <div className="segmented" role="radiogroup" aria-label="Soort invoer">
            <button type="button" role="radio" aria-checked={mode === 'daily'} className={mode === 'daily' ? 'active' : ''} onClick={() => switchMode('daily')}>
              Dagomzet
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'weekly'}
              className={mode === 'weekly' ? 'active' : ''}
              disabled={!canUseWeekly}
              onClick={() => switchMode('weekly')}
            >
              Weekkosten
            </button>
          </div>

          {!canUseWeekly && (
            <p className="field-hint">
              Weekkosten invoeren kan met een abonnement met volledige financiële invoer.{' '}
              <UpgradeLink />
            </p>
          )}

          <label className="field">
            <span>{mode === 'daily' ? 'Datum' : 'Een dag in de week'}</span>
            <input
              type="date"
              name="invoer_datum"
              value={date}
              onChange={(e) => {
                if (mondayOf(e.target.value) !== mondayOf(date)) stopEditingWeekCosts()
                setDate(e.target.value)
                setFieldErrors((current) => withoutField(current, 'invoer_datum'))
              }}
              aria-invalid={fieldErrors.invoer_datum ? true : undefined}
            />
            <FieldError message={fieldErrors.invoer_datum ?? previewFields.invoer_datum} />
          </label>

          {mode === 'daily' && <p className="field-hint">Vul de omzet in inclusief btw. Je kunt ook één tarief invullen.</p>}
          {mode === 'weekly' && <p className="field-hint">Bedragen exclusief btw. Vul alleen in wat je hebt; een leeg veld telt als 0.</p>}

          {mode === 'weekly' && savedWeekCosts && (
            <div className="alert alert-info">
              {editingWeekCosts ? (
                <p>Je wijzigt de opgeslagen bedragen van deze week. Opslaan vervangt ze.</p>
              ) : (
                <p>
                  Al opgeslagen voor deze week:{' '}
                  {COST_FIELDS.map((field) => `${SHORT_COST_LABELS[field]} ${formatEuro(savedWeekCosts[field])}`).join(' · ')}. Kocht je nog
                  iets? Vul alleen dat bedrag in; bij opslaan kies je of je het optelt.
                </p>
              )}
              <button className="button button-link" type="button" onClick={editingWeekCosts ? stopEditingWeekCosts : startEditingWeekCosts}>
                {editingWeekCosts ? 'Stoppen met wijzigen' : 'Opgeslagen bedragen wijzigen'}
              </button>
            </div>
          )}

          <div className="form-grid">
            {fieldsFor(mode).map((field) => {
              const error = fieldErrors[field] ?? previewFields[field]
              return (
                <label key={field} className="field">
                  <span>
                    {LABELS[field]}
                    {mode === 'daily' ? ' (incl.)' : ''}
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    name={field}
                    placeholder="0,00"
                    value={amounts[field] ?? ''}
                    onChange={(e) => setAmount(field, e.target.value)}
                    aria-invalid={error ? true : undefined}
                  />
                  <FieldError message={error} />
                </label>
              )
            })}
          </div>
          <FieldError message={fieldErrors.omzet} />
          <FieldError message={fieldErrors.kosten} />

          {existingDay && (
            <p className="alert alert-info">
              Op {formatDay(existingDay.date)} staat al {formatEuro(existingDay.omzet)} omzet (excl. btw). Bij opslaan kies je of je
              optelt, vervangt of verwijdert.
            </p>
          )}

          {notice && (
            <div className={`alert ${notice.tone === 'error' ? 'alert-error' : 'alert-success'}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
              <p>{notice.text}</p>
              {notice.upgrade && (
                <UpgradeLink />
              )}
            </div>
          )}

          <button className="button button-primary" type="submit" disabled={saving || !date}>
            {saving ? 'Opslaan…' : 'Opslaan'}
          </button>
        </form>
      </section>

      <PreviewCard mode={mode} preview={preview} data={previewData} addsToWeek={addsToWeek} />

      <Registrations daily={data.daily} weeks={data.weeks} />

      {duplicate && (
        <DuplicateDialog
          duplicate={duplicate}
          busy={saving}
          onChoose={(action) => void save(action)}
          onCancel={() => setDuplicate(null)}
        />
      )}

      {askWeekCosts && (
        <WeekCostDialog busy={saving} onChoose={(action) => void save(action)} onCancel={() => setAskWeekCosts(false)} />
      )}
    </main>
  )
}

function PreviewCard({ mode, preview, data, addsToWeek }: { mode: FinancialMode; preview: Preview; data?: FinancialPreview; addsToWeek: boolean }) {
  return (
    <section className="card" aria-live="polite" aria-busy={preview.kind === 'loading'}>
      <h2>Doorrekening{data?.periode ? ` · ${data.periode}` : ''}</h2>
      {preview.kind === 'idle' && <p className="muted">Vul bedragen in om direct te zien wat dit met je week doet.</p>}
      {preview.kind === 'error' && <p className="muted">De doorrekening is nu niet beschikbaar. Opslaan kan wel.</p>}
      {preview.kind === 'loading' && !data && <p className="muted">Rekenen…</p>}
      {data && (
        <>
          <dl className="figures">
            {mode === 'daily' && (
              <div className="figure">
                <dt>Dagomzet (excl. btw)</dt>
                <dd>{formatEuro(data.figures.dagomzet)}</dd>
              </div>
            )}
            <div className="figure">
              <dt>Weekomzet</dt>
              <dd>{formatEuro(data.figures.weekomzet)}</dd>
            </div>
            <div className="figure">
              <dt>Weekkosten</dt>
              <dd>{formatEuro(data.figures.totale_kosten)}</dd>
            </div>
            <div className={`figure figure-highlight${data.figures.nettowinst < 0 ? ' negative' : ''}`}>
              <dt>Nettowinst</dt>
              <dd>{formatEuro(data.figures.nettowinst)}</dd>
            </div>
          </dl>
          <dl className="figures figures-compact">
            <div className="figure">
              <dt>Winstmarge</dt>
              <dd>{formatPercent(data.percentages.winstmarge)}</dd>
            </div>
            <div className="figure">
              <dt>Inkoop</dt>
              <dd>{formatPercent(data.percentages.inkoopkosten)}</dd>
            </div>
            <div className="figure">
              <dt>Personeel</dt>
              <dd>{formatPercent(data.percentages.personeelskosten)}</dd>
            </div>
            <div className="figure">
              <dt>Huur</dt>
              <dd>{formatPercent(data.percentages.huurkosten)}</dd>
            </div>
          </dl>
          {data.has_existing_day && (
            <p className="muted small">Gerekend alsof deze invoer de bestaande omzet van die dag vervangt.</p>
          )}
          {mode === 'weekly' && addsToWeek && (
            <p className="muted small">Gerekend met de opgeslagen weekkosten plus wat je nu invult.</p>
          )}
        </>
      )}
    </section>
  )
}

function vatBreakdown(day: DailyRegistration): string {
  return VAT_PARTS.filter(([key]) => Number(day[key]) !== 0)
    .map(([key, label]) => `${label}: ${formatEuro(Number(day[key]))}`)
    .join(' · ')
}

function weekCostTotal(week: WeekRegistration): number | null {
  if (!week.costs) return null
  return COST_FIELDS.reduce((sum, field) => sum + (week.costs?.[field] ?? 0), 0)
}

function Registrations({ daily, weeks }: { daily: DailyRegistration[]; weeks: WeekRegistration[] }) {
  if (daily.length === 0 && weeks.length === 0) {
    return (
      <section className="card">
        <h2>Eerdere registraties</h2>
        <p className="muted">Je hebt nog geen registraties. Wat je hierboven opslaat, verschijnt hier en op je dashboard.</p>
      </section>
    )
  }

  return (
    <>
      {weeks.length > 0 && (
        <section className="card">
          <h2>Weken</h2>
          <ul className="list">
            {weeks.map((week) => {
              const costs = weekCostTotal(week)
              return (
                <li key={week.week_key} className="list-row">
                  <span>
                    {week.label || week.week_key}
                    <span className="list-sub">Omzet {formatEuro(week.omzet)}</span>
                  </span>
                  <span className="list-value">{costs === null ? <span className="muted">Geen weekkosten</span> : `Kosten ${formatEuro(costs)}`}</span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {daily.length > 0 && (
        <section className="card">
          <h2>Dagomzet</h2>
          <ul className="list">
            {daily.map((day) => (
              <li key={day.date} className="list-row">
                <span>
                  {formatDay(day.date)}
                  <span className="list-sub">Incl. btw: {vatBreakdown(day) || formatEuro(0)}</span>
                </span>
                <span className="list-value">{formatEuro(day.omzet)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/** Keuze bij weekkosten voor een week waarvoor al kosten zijn opgeslagen. */
function WeekCostDialog({ busy, onChoose, onCancel }: { busy: boolean; onChoose: (action: DuplicateAction) => void; onCancel: () => void }) {
  const firstButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    firstButton.current?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !busy) onCancel()
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="week-cost-title" aria-describedby="week-cost-text">
        <h2 id="week-cost-title">Kosten voor deze week gevonden</h2>
        <p id="week-cost-text">Voor deze week zijn al kosten opgeslagen. Wat wil je doen?</p>
        <div className="stack">
          <button ref={firstButton} className="button button-primary" type="button" disabled={busy} onClick={() => onChoose('add')}>
            Bij de kosten optellen
          </button>
          <p className="muted small">
            Voor een nieuwe aankoop of rekening. Voorbeeld: er staat € 500 inkoop en je vult € 150 in. Dan wordt het € 650.
          </p>
          <button className="button button-secondary" type="button" disabled={busy} onClick={() => onChoose('replace')}>
            Bestaande kosten vervangen
          </button>
          <p className="muted small">Als je een bedrag verbetert. Wat je invult, worden de nieuwe weekbedragen. Een leeg veld wordt € 0.</p>
          <button className="button button-link" type="button" disabled={busy} onClick={onCancel}>
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}

function DuplicateDialog({
  duplicate,
  busy,
  onChoose,
  onCancel,
}: {
  duplicate: FinancialDuplicate
  busy: boolean
  onChoose: (action: DuplicateAction) => void
  onCancel: () => void
}) {
  const firstButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    firstButton.current?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !busy) onCancel()
  }

  const can = (action: DuplicateAction) => duplicate.actions.includes(action)

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="duplicate-title" aria-describedby="duplicate-text">
        <h2 id="duplicate-title">Deze dag is al ingevuld</h2>
        <p id="duplicate-text">
          Op {formatDay(duplicate.date)} staat al
          {duplicate.existing ? ` ${formatEuro(duplicate.existing.omzet)} omzet (excl. btw)` : ' een omzetregistratie'}. Wat wil je
          doen?
        </p>
        <div className="stack">
          {can('add') && (
            <button ref={firstButton} className="button button-primary" type="button" disabled={busy} onClick={() => onChoose('add')}>
              Optellen bij de bestaande omzet
            </button>
          )}
          {can('replace') && (
            <button className="button button-secondary" type="button" disabled={busy} onClick={() => onChoose('replace')}>
              Bestaande omzet vervangen
            </button>
          )}
          {can('delete') && (
            <button className="button button-danger" type="button" disabled={busy} onClick={() => onChoose('delete')}>
              Bestaande omzet verwijderen
            </button>
          )}
          {can('delete') && <p className="muted small">Bij verwijderen wordt je nieuwe invoer niet opgeslagen.</p>}
          <button className="button button-link" type="button" disabled={busy} onClick={onCancel}>
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}
