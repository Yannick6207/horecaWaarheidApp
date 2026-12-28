import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import {
  COST_CATEGORIES,
  costsApi,
  isCostCategory,
  type CostCategory,
  type CostCategoryWeek,
  type CostDuplicateMatch,
  type CostInput,
  type CostItem,
  type CostManualLeading,
  type CostResolve,
  type CostSaved,
  type CostWeek,
} from '../api/costs'
import { isApiError } from '../api/http'
import type { BulkFailure, BulkSummary } from '../lib/costsConfirm'
import { CATEGORY_LABELS, COST_SAVE_TIMEOUT_MS, costTitle, fiveYearsBefore, STATUS_LABELS, VAT_RATES, weekLabel } from '../lib/costs'
import { formatCents, formatDay } from '../lib/format'
import { centsToInput, parseEuroCents, vatCents } from '../lib/money'
import { purchaseErrorText } from '../native/purchaseLinks'
import { FieldError } from './FieldError'
import { UpgradeLink } from './UpgradeLink'

/* -------------------------------------------------------------------------
 * Formulier
 * ---------------------------------------------------------------------- */

interface FormValues {
  category: CostCategory | ''
  cost_date: string
  net: string
  vat: string
  /** Gekozen btw-knop; null zodra het btw-bedrag met de hand is aangepast. */
  rate: number | null
  supplier: string
  document_number: string
  description: string
}

function initialValues(item: CostItem | undefined, today: string): FormValues {
  if (!item) return { category: '', cost_date: today, net: '', vat: '', rate: null, supplier: '', document_number: '', description: '' }
  const rate = VAT_RATES.slice().reverse().find((r) => vatCents(item.net_cents, r) === item.vat_cents) ?? null
  return {
    category: item.category,
    cost_date: item.cost_date,
    net: centsToInput(item.net_cents),
    vat: centsToInput(item.vat_cents),
    rate,
    supplier: item.supplier,
    document_number: item.document_number,
    description: item.description,
  }
}

/** Velden van de API (data.fields) bij het juiste formulierveld. */
const FIELD_FOR: Record<string, string> = { net_cents: 'net', vat_cents: 'vat', gross_cents: 'total' }

function mapFields(fields: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, message] of Object.entries(fields ?? {})) result[FIELD_FOR[key] ?? key] = message
  return result
}

/** Kan het verzoek de server bereikt hebben zonder dat we het antwoord kregen? */
function outcomeUnknown(error: unknown, timedOut: boolean): boolean {
  if (timedOut) return true
  return isApiError(error) && (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504)
}

export function CostForm({
  item,
  today,
  onSaved,
  onUncertain,
  onCancel,
}: {
  /** Leeg: nieuwe post. */
  item?: CostItem
  today: string
  onSaved: (saved: CostSaved) => void
  /** Geen antwoord (time-out of netwerk): de lijst verversen, niet opnieuw versturen. */
  onUncertain: () => void
  onCancel: () => void
}) {
  const [values, setValues] = useState<FormValues>(() => initialValues(item, today))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<{ text: string; upgrade?: boolean; tone: 'error' | 'warning' } | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const editing = item !== undefined

  const net = values.net.trim() ? parseEuroCents(values.net) : null
  const vat = values.vat.trim() ? parseEuroCents(values.vat) : null
  const total = net?.ok && vat?.ok ? net.cents + vat.cents : null

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => {
      const field = key === 'rate' ? 'vat' : key
      if (!(field in current) && !('total' in current)) return current
      const next = { ...current }
      delete next[field]
      delete next.total
      return next
    })
  }

  const setNet = (text: string) => {
    set('net', text)
    // Een gekozen btw-knop rekent mee met het nieuwe bedrag.
    if (values.rate !== null) {
      const parsed = parseEuroCents(text)
      setValues((current) => ({ ...current, net: text, vat: parsed.ok ? centsToInput(vatCents(parsed.cents, current.rate ?? 0)) : current.vat }))
    }
  }

  const chooseRate = (rate: number) => {
    const parsed = parseEuroCents(values.net)
    setValues((current) => ({ ...current, rate, vat: parsed.ok ? centsToInput(vatCents(parsed.cents, rate)) : current.vat }))
    setErrors((current) => {
      if (!('vat' in current)) return current
      const next = { ...current }
      delete next.vat
      return next
    })
  }

  const validate = (): CostInput | null => {
    const found: Record<string, string> = {}
    if (!isCostCategory(values.category)) found.category = 'Kies een kostensoort.'
    if (!values.cost_date) found.cost_date = 'Kies een datum.'
    else if (today && values.cost_date > today) found.cost_date = 'De datum mag niet later zijn dan vandaag.'

    const netParsed = parseEuroCents(values.net)
    if (!netParsed.ok) found.net = netParsed.error
    else if (netParsed.cents <= 0) found.net = 'Het bedrag excl. btw moet hoger zijn dan 0.'

    const vatParsed = values.vat.trim() ? parseEuroCents(values.vat) : null
    if (!vatParsed) found.vat = 'Vul het btw-bedrag in, of kies 0%, 9% of 21%.'
    else if (!vatParsed.ok) found.vat = vatParsed.error
    else if (vatParsed.cents < 0) found.vat = 'Het btw-bedrag mag niet negatief zijn.'

    setErrors(found)
    if (Object.keys(found).length > 0 || !netParsed.ok || !vatParsed?.ok) return null
    return {
      category: values.category as CostCategory,
      cost_date: values.cost_date,
      net_cents: netParsed.cents,
      vat_cents: vatParsed.cents,
      supplier: values.supplier,
      document_number: values.document_number,
      description: values.description,
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (savingRef.current) return // dubbel klikken
    setNotice(null)
    const input = validate()
    if (!input) return

    savingRef.current = true
    setSaving(true)
    const controller = new AbortController()
    let timedOut = false
    const timer = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, COST_SAVE_TIMEOUT_MS)

    try {
      const saved = editing ? await costsApi.update(item.id, input, controller.signal) : await costsApi.create(input, controller.signal)
      onSaved(saved)
    } catch (error) {
      if (isApiError(error) && error.status === 401) return
      if (outcomeUnknown(error, timedOut)) {
        // Nooit automatisch opnieuw: de post kan al zijn opgeslagen.
        setNotice({
          tone: 'warning',
          text: editing
            ? 'Er kwam geen antwoord van de server. De lijst is ververst: controleer of je wijziging is opgeslagen.'
            : 'Er kwam geen antwoord van de server. De lijst is ververst: controleer of de post erin staat voordat je opnieuw opslaat.',
        })
        onUncertain()
        return
      }
      if (isApiError(error)) {
        setErrors(mapFields(error.fields))
        setNotice({ tone: 'error', text: purchaseErrorText(error.code, error.message), upgrade: error.code === 'hw_costs_feature_required' })
        if (error.code === 'hw_costs_invalid_state' || error.code === 'hw_costs_not_found') onUncertain()
      } else {
        setNotice({ tone: 'error', text: 'Opslaan is mislukt. Probeer het opnieuw.' })
      }
    } finally {
      window.clearTimeout(timer)
      savingRef.current = false
      setSaving(false)
    }
  }

  const minDate = fiveYearsBefore(today)

  return (
    <section className="card" aria-labelledby="cost-form-title">
      <h2 id="cost-form-title">{editing ? 'Post wijzigen' : 'Kost toevoegen'}</h2>
      <form className="form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-grid">
          <label className="field">
            <span>Kostensoort</span>
            <select name="category" value={values.category} onChange={(e) => set('category', e.target.value as CostCategory | '')} aria-invalid={errors.category ? true : undefined}>
              <option value="">Kies een kostensoort</option>
              {COST_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
            <FieldError message={errors.category} />
          </label>

          <label className="field">
            <span>Datum</span>
            <input
              type="date"
              name="cost_date"
              value={values.cost_date}
              max={today || undefined}
              min={minDate || undefined}
              onChange={(e) => set('cost_date', e.target.value)}
              aria-invalid={errors.cost_date ? true : undefined}
            />
            <FieldError message={errors.cost_date} />
          </label>

          <label className="field">
            <span>Bedrag excl. btw</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              name="net"
              placeholder="0,00"
              value={values.net}
              onChange={(e) => setNet(e.target.value)}
              aria-invalid={errors.net ? true : undefined}
            />
            <FieldError message={errors.net} />
          </label>

          <div className="field">
            <label htmlFor="cost-vat">Btw</label>
            <div className="cost-vat">
              <input
                id="cost-vat"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                name="vat"
                placeholder="0,00"
                value={values.vat}
                onChange={(e) => {
                  set('vat', e.target.value)
                  set('rate', null)
                }}
                aria-invalid={errors.vat ? true : undefined}
              />
              <div className="cost-vat-rates" role="group" aria-label="Btw-percentage">
                {VAT_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    className={`button button-secondary button-small${values.rate === rate ? ' active' : ''}`}
                    aria-pressed={values.rate === rate}
                    onClick={() => chooseRate(rate)}
                  >
                    {rate}%
                  </button>
                ))}
              </div>
            </div>
            <FieldError message={errors.vat} />
          </div>
        </div>

        <p className="cost-total" aria-live="polite">
          <span>Totaal incl. btw</span>
          <strong>{total === null ? '–' : formatCents(total)}</strong>
        </p>
        <FieldError message={errors.total} />

        <div className="form-grid">
          <label className="field">
            <span>Leverancier (optioneel)</span>
            <input type="text" name="supplier" maxLength={190} autoComplete="off" value={values.supplier} onChange={(e) => set('supplier', e.target.value)} aria-invalid={errors.supplier ? true : undefined} />
            <FieldError message={errors.supplier} />
          </label>
          <label className="field">
            <span>Documentnummer (optioneel)</span>
            <input
              type="text"
              name="document_number"
              maxLength={64}
              autoComplete="off"
              value={values.document_number}
              onChange={(e) => set('document_number', e.target.value)}
              aria-invalid={errors.document_number ? true : undefined}
            />
            <FieldError message={errors.document_number} />
          </label>
        </div>

        <label className="field">
          <span>Omschrijving (optioneel)</span>
          <textarea name="description" rows={2} maxLength={500} value={values.description} onChange={(e) => set('description', e.target.value)} aria-invalid={errors.description ? true : undefined} />
          <FieldError message={errors.description} />
        </label>

        {notice && (
          <div className={`alert alert-${notice.tone}`} role="alert">
            <p>{notice.text}</p>
            {notice.upgrade && <UpgradeLink />}
          </div>
        )}

        <div className="button-row">
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? 'Opslaan…' : editing ? 'Wijziging opslaan' : 'Toevoegen'}
          </button>
          <button className="button button-secondary" type="button" disabled={saving} onClick={onCancel}>
            Annuleren
          </button>
        </div>
        {!editing && <p className="muted small">Een nieuwe post staat eerst bij Te bevestigen en telt pas mee als je hem bevestigt.</p>}
      </form>
    </section>
  )
}

/* -------------------------------------------------------------------------
 * Weekoverzicht
 * ---------------------------------------------------------------------- */

function CategoryWeekRow({ category, week }: { category: CostCategory; week: CostCategoryWeek }) {
  const lines: ReactNode[] = []
  if (week.leading === 'manual') {
    lines.push(<span key="lead">Handmatig weekbedrag is leidend</span>)
    if (week.confirmed_count > 0) lines.push(<span key="items">Posten (tellen niet mee): {formatCents(week.items_cents)}</span>)
    if (week.changed_by_hand) lines.push(<span key="hand">Het weekbedrag is op het weekformulier gewijzigd.</span>)
  } else {
    if (week.base_cents !== 0) {
      lines.push(
        <span key="base">
          {week.base_cents > 0 ? 'Handmatig deel' : 'Handmatige correctie'}: {formatCents(week.base_cents)}
        </span>,
      )
    }
    if (week.base_cents !== 0 || week.confirmed_count > 0) {
      lines.push(
        <span key="items">
          Som van de posten: {formatCents(week.items_cents)} ({week.confirmed_count} bevestigd)
        </span>,
      )
    }
  }
  if (week.pending_count > 0) lines.push(<span key="pending">{week.pending_count} te bevestigen</span>)

  return (
    <li className="list-row">
      <span>
        {CATEGORY_LABELS[category]}
        {lines.map((line, i) => (
          <span key={i} className="list-sub">
            {line}
          </span>
        ))}
      </span>
      <span className="list-value">{formatCents(week.week_cents)}</span>
    </li>
  )
}

export function WeekSummary({ week }: { week: CostWeek }) {
  return (
    <section className="card" aria-labelledby="cost-week-title">
      <h2 id="cost-week-title">Weekbedragen {weekLabel(week.week_key)}</h2>
      <ul className="list">
        {COST_CATEGORIES.map((category) => (
          <CategoryWeekRow key={category} category={category} week={week.categories[category]} />
        ))}
      </ul>
    </section>
  )
}

/* -------------------------------------------------------------------------
 * Dialogen
 * ---------------------------------------------------------------------- */

function Dialog({ id, title, onEscape, children, role = 'dialog' }: { id: string; title: string; onEscape?: () => void; children: ReactNode; role?: 'dialog' | 'alertdialog' }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && onEscape) onEscape()
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div ref={ref} className="dialog dialog-scroll" role={role} aria-modal="true" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`}>{title}</h2>
        {children}
      </div>
    </div>
  )
}

/** De post die bevestigd wordt, kort. */
function Subject({ item }: { item?: CostItem }) {
  if (!item) return null
  return (
    <p className="muted small">
      {costTitle(item)} · {CATEGORY_LABELS[item.category]} · {formatDay(item.cost_date)} · {formatCents(item.gross_cents)} incl. btw
    </p>
  )
}

export function DuplicateDialog({
  item,
  matches,
  bulk,
  onChoose,
}: {
  item?: CostItem
  matches: CostDuplicateMatch[]
  /** Groepsbevestiging: "Overslaan" in plaats van "Annuleren". */
  bulk: boolean
  onChoose: (allow: boolean) => void
}) {
  return (
    <Dialog id="cost-duplicate" title="Mogelijk dubbele post" onEscape={() => onChoose(false)}>
      <Subject item={item} />
      <p>Deze post lijkt op {matches.length === 1 ? 'een post die al bestaat' : `${matches.length} posten die al bestaan`}:</p>
      <ul className="list">
        {matches.map((match) => (
          <li key={match.id} className="list-row">
            <span>
              {match.supplier || 'Zonder leverancier'}
              {match.document_number && ` · ${match.document_number}`}
              <span className="list-sub">
                {formatDay(match.cost_date)} · {STATUS_LABELS[match.status] ?? match.status}
              </span>
            </span>
            <span className="list-value">{formatCents(match.gross_cents)}</span>
          </li>
        ))}
      </ul>
      <div className="stack">
        <button className="button button-secondary" type="button" onClick={() => onChoose(false)}>
          {bulk ? 'Overslaan' : 'Annuleren'}
        </button>
        <button className="button button-primary" type="button" onClick={() => onChoose(true)}>
          Toch bevestigen
        </button>
      </div>
    </Dialog>
  )
}

export function ManualLeadingDialog({
  info,
  count,
  item,
  bulk,
  onChoose,
}: {
  info: CostManualLeading
  /** Aantal posten in deze week en kostensoort (groepsbevestiging). */
  count?: number
  item?: CostItem
  bulk: boolean
  onChoose: (choice: CostResolve | null) => void
}) {
  const category = info.category ? CATEGORY_LABELS[info.category] : 'deze kostensoort'
  return (
    <Dialog id="cost-manual" title={`Handmatig weekbedrag voor ${category.toLowerCase()}`} onEscape={() => onChoose(null)}>
      <Subject item={item} />
      <p>
        In {weekLabel(info.week_key)} staat voor {category.toLowerCase()} nu <strong>{formatCents(info.existing_cents)}</strong>
        {info.confirmed_count > 0 ? `, waarvan ${formatCents(info.confirmed_cents)} uit ${info.confirmed_count} bevestigde ${info.confirmed_count === 1 ? 'post' : 'posten'}` : ''}.
        {bulk && count ? ` Je bevestigt hier ${count} ${count === 1 ? 'post' : 'posten'}.` : ''} Wat moet er gebeuren?
      </p>
      <div className="stack">
        <button className="button button-primary" type="button" onClick={() => onChoose('add')}>
          Toevoegen, wordt {formatCents(info.add_cents)}
        </button>
        <small className="muted">Het handmatige bedrag blijft staan en de {bulk && count && count > 1 ? 'posten komen' : 'post komt'} erbij.</small>
        <button className="button button-secondary" type="button" onClick={() => onChoose('replace')}>
          Vervangen, wordt {formatCents(info.replace_cents)}
        </button>
        <small className="muted">Het weekbedrag wordt de som van de bevestigde posten.</small>
        <button className="button button-link" type="button" onClick={() => onChoose(null)}>
          {bulk ? 'Overslaan' : 'Annuleren'}
        </button>
      </div>
    </Dialog>
  )
}

export function BusyDialog({ busy, onRetry, onCancel }: { busy: boolean; onRetry: () => void; onCancel: () => void }) {
  return (
    <Dialog id="cost-busy" title="Deze week wordt net bijgewerkt" onEscape={onCancel}>
      <p>Er wordt op dit moment iets anders in deze week opgeslagen. Probeer het over een paar seconden opnieuw.</p>
      <div className="stack">
        <button className="button button-primary" type="button" disabled={busy} onClick={onRetry}>
          {busy ? 'Bezig…' : 'Opnieuw proberen'}
        </button>
        <button className="button button-link" type="button" onClick={onCancel}>
          Annuleren
        </button>
      </div>
    </Dialog>
  )
}

export function DeleteCostDialog({ item, busy, onConfirm, onCancel }: { item: CostItem; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Dialog id="cost-delete" title="Post verwijderen?" role="alertdialog" onEscape={onCancel}>
      <Subject item={item} />
      <p>
        De post wordt helemaal verwijderd.
        {item.status === 'confirmed' ? ' Telt hij mee in het weekbedrag, dan gaat dat bedrag omlaag.' : ''} Dit kun je niet ongedaan maken.
      </p>
      <div className="stack">
        <button className="button button-secondary" type="button" onClick={onCancel}>
          Post behouden
        </button>
        <button className="button button-danger" type="button" disabled={busy} onClick={onConfirm}>
          {busy ? 'Verwijderen…' : 'Post verwijderen'}
        </button>
      </div>
    </Dialog>
  )
}

export function BulkSummaryDialog({ summary, items, onClose }: { summary: BulkSummary; items: Map<number, CostItem>; onClose: () => void }) {
  const name = (failure: BulkFailure) => {
    const item = items.get(failure.id)
    return item ? costTitle(item) : `Post ${failure.id}`
  }
  return (
    <Dialog id="cost-summary" title="Groepsbevestiging klaar" onEscape={onClose}>
      <dl className="figures figures-compact">
        <div className="figure">
          <dt>Bevestigd</dt>
          <dd>{summary.confirmed.length}</dd>
        </div>
        <div className="figure">
          <dt>Overgeslagen</dt>
          <dd>{summary.skipped.length}</dd>
        </div>
        <div className="figure">
          <dt>Mislukt</dt>
          <dd>{summary.failed.length}</dd>
        </div>
      </dl>
      {summary.failed.length > 0 && (
        <ul className="list">
          {summary.failed.map((failure) => (
            <li key={failure.id} className="list-row">
              <span>
                {name(failure)}
                <span className="list-sub">{failure.code === 'hw_costs_busy' ? 'Deze week werd net bijgewerkt. Probeer het opnieuw.' : failure.message}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <button className="button button-primary" type="button" onClick={onClose}>
        Sluiten
      </button>
    </Dialog>
  )
}
