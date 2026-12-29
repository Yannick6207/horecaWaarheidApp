import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  COST_CATEGORIES,
  costsApi,
  type ConfirmOptions,
  type CostDuplicateMatch,
  type CostItem,
  type CostManualLeading,
  type CostResolve,
  type CostWarning,
  type ReceiptSaved,
} from '../api/costs'
import { isApiError } from '../api/http'
import { useAuth } from '../auth/authContext'
import { BackLink } from '../components/BackLink'
import { BusyDialog, DuplicateDialog, ManualLeadingDialog } from '../components/CostParts'
import { FieldError } from '../components/FieldError'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { UpgradeLink } from '../components/UpgradeLink'
import { CATEGORY_LABELS, confirmedNotice, COST_SAVE_TIMEOUT_MS, costTitle, fiveYearsBefore, outcomeUnknown } from '../lib/costs'
import { confirmCost } from '../lib/costsConfirm'
import { costsChangedElsewhere } from '../lib/costsStore'
import { DOCUMENT_ACCEPT, documentFileError, readDocument, sha256Hex } from '../lib/documentText'
import { formatCents } from '../lib/format'
import {
  addLine,
  formFromDraft,
  lineErrorKey,
  linesNetCents,
  MAX_RECEIPT_LINES,
  RECEIPT_LIMITS,
  receiptFieldErrors,
  removeLine,
  setField,
  setLineField,
  validateReceipt,
  type FieldMark,
  type ReceiptForm,
  type ReceiptLineField,
  type ReceiptTextField,
} from '../lib/receiptForm'
import { parseReceipt } from '../lib/receiptParse'
import { canScanDocument, scanDocument, ScanError } from '../native/documentScan'
import { readBlob } from '../native/hwScanner'
import { MOBILE_NOTICES, purchaseErrorText, purchaseNoticeText } from '../native/purchaseLinks'
import { canRecognizeText } from '../native/textRecognition'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; today: string; canWrite: boolean }
type Tone = 'success' | 'error' | 'warning' | 'info'
type Notice = { tone: Tone; text: string; upgrade?: boolean }

interface Check {
  hash: string
  /** data:-URL (de Tauri-CSP staat geen blob: toe), of null. */
  preview: string | null
  form: ReceiptForm
  /** Uit de parser: uitleg bij onzekere waarden. */
  notes: string[]
  /** De herkende rijen, om na te lezen. */
  text: string[]
  credit: boolean
  /** Waarom er niets is ingevuld (onleesbaar, fout bij herkennen, browser). */
  readNotice: Notice | null
}

interface Done {
  item: CostItem
  notice: Notice
  warnings: CostWarning[]
}

type Phase = { kind: 'choose' } | { kind: 'reading' } | { kind: 'check'; check: Check } | { kind: 'done'; done: Done }

type Dialog =
  | { kind: 'duplicate'; item: CostItem; matches: CostDuplicateMatch[]; resolve: (allow: boolean) => void }
  | { kind: 'manual'; item: CostItem; info: CostManualLeading; resolve: (choice: CostResolve | null) => void }
  | { kind: 'busy'; item: CostItem; options: ConfirmOptions; warnings: CostWarning[] }

const READ_ONLY_TEXT = 'Bonnen toevoegen kan met een abonnement met volledige financiële invoer.'
const BROWSER_TEXT = 'In de browser wordt een foto niet uitgelezen: dat kan alleen in de app. Een PDF met tekst wordt wel gelezen. Je vult de rest zelf in.'
const RATE_LIMIT_TEXT = 'Je hebt veel bonnen kort na elkaar opgeslagen. Wacht een minuut en probeer het opnieuw.'
const NO_ANSWER_TEXT =
  'Er kwam geen antwoord van de server. Je gegevens staan er nog. Opnieuw proberen is veilig: dezelfde bon wordt niet twee keer opgeslagen.'

const MARKS: Record<Exclude<FieldMark, 'edited' | null>, { label: string; tone: string }> = {
  found: { label: 'Gevonden', tone: 'tone-green' },
  uncertain: { label: 'Onzeker', tone: 'tone-orange' },
  derived: { label: 'Berekend', tone: 'tone-neutral' },
  missing: { label: 'Niet gevonden', tone: 'tone-red' },
}

function Mark({ mark }: { mark: FieldMark }) {
  if (mark === null || mark === 'edited') return null
  return <span className={`badge ${MARKS[mark].tone} receipt-mark`}>{MARKS[mark].label}</span>
}

/** Rand om een veld dat nagekeken moet worden. */
const markClass = (mark: FieldMark): string | undefined => (mark === 'uncertain' ? 'receipt-uncertain' : mark === 'missing' ? 'receipt-missing' : undefined)

function toDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}

/**
 * Bon scannen (/kosten/bon): foto of bestand → tekst herkennen op het toestel
 * → de gebruiker controleert alle velden → POST /costs/receipts, en daarna
 * eventueel bevestigen. De foto gaat niet naar de server, alleen de hash.
 */
export function ReceiptScanPage() {
  const { user } = useAuth()
  const userId = user?.id
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [phase, setPhase] = useState<Phase>({ kind: 'choose' })
  const [scanner, setScanner] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [warnings, setWarnings] = useState<string[]>([])
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)
  /** Laatste keuze, voor "Opnieuw proberen" na geen antwoord. */
  const [retry, setRetry] = useState<boolean | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const busyRef = useRef(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })
    costsApi
      .list({}, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setLoad({ kind: 'ready', today: data.today, canWrite: data.can_write })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De gegevens konden niet geladen worden.' })
      })
    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => {
    let active = true
    void canScanDocument().then((available) => {
      if (active) setScanner(available)
    })
    return () => {
      active = false
    }
  }, [])

  const header = (
    <>
      <BackLink to="/kosten">Kosten</BackLink>
      <div className="page-header">
        <h1>Bon scannen</h1>
      </div>
    </>
  )

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Laden…" />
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
          <button className="button button-primary" type="button" onClick={() => setReloadKey((key) => key + 1)}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const today = load.today

  if (!load.canWrite) {
    return (
      <main className="content">
        {header}
        <div className="alert alert-info">
          <p>{purchaseNoticeText(READ_ONLY_TEXT, MOBILE_NOTICES.notInPlan)}</p>
          <UpgradeLink />
        </div>
      </main>
    )
  }

  /* ---------------------------------------------------------------------
   * Kiezen en lezen
   * ------------------------------------------------------------------ */

  const reset = () => {
    setPhase({ kind: 'choose' })
    setNotice(null)
    setErrors({})
    setWarnings([])
    setChecked(false)
    setRetry(null)
    setPreviewFailed(false)
  }

  /** Leest de bon. `original` is het bestand of de scan zelf: daarvan is de hash. */
  const read = async (original: Blob) => {
    reset()
    setPhase({ kind: 'reading' })
    let hash: string
    try {
      hash = await sha256Hex(await readBlob(original))
    } catch {
      setPhase({ kind: 'choose' })
      setNotice({ tone: 'error', text: 'Het bestand kon niet worden gelezen. Kies het opnieuw.' })
      return
    }

    let check: Check = { hash, preview: null, form: formFromDraft(null), notes: [], text: [], credit: false, readNotice: null }
    try {
      const [page] = await readDocument(original, { maxPages: 1 })
      const image = page?.image ?? (original.type.startsWith('image/') ? original : null)
      check = { ...check, preview: image ? await toDataUrl(image) : null }
      if (!page || !page.result) {
        const browser = page?.error?.code === 'ocr_unavailable' && !canRecognizeText()
        check.readNotice = browser
          ? { tone: 'info', text: 'Deze bon is niet uitgelezen: dat kan alleen in de app. Vul de gegevens zelf in.' }
          : { tone: 'warning', text: `${page?.error?.message ?? 'De tekst kon niet worden gelezen.'} Vul de gegevens zelf in, of probeer het opnieuw.` }
      } else {
        const draft = parseReceipt(page.result.lines, { today })
        if (!draft.readable) {
          check.readNotice = { tone: 'warning', text: 'Op deze bon kon niets bruikbaars worden gelezen. Vul de gegevens zelf in, of probeer het opnieuw met een scherpere foto.' }
          check.text = draft.text
        } else {
          check = { ...check, form: formFromDraft(draft), notes: draft.notes, text: draft.text, credit: draft.credit }
        }
      }
    } catch {
      check.readNotice = { tone: 'warning', text: 'De tekst kon niet worden gelezen. Vul de gegevens zelf in, of probeer het opnieuw.' }
    }
    setPhase({ kind: 'check', check })
  }

  const scan = async () => {
    setNotice(null)
    try {
      const pages = await scanDocument({ maxPages: 1 })
      if (pages && pages[0]) await read(pages[0])
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof ScanError ? err.message : 'Het scannen is mislukt.' })
    }
  }

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // hetzelfde bestand nog eens kiezen moet ook werken
    if (!file) return
    const error = documentFileError(file)
    if (error) {
      setNotice({ tone: 'error', text: error })
      return
    }
    void read(file)
  }

  /* ---------------------------------------------------------------------
   * Opslaan en bevestigen
   * ------------------------------------------------------------------ */

  const updateCheck = (update: (check: Check) => Check) =>
    setPhase((current) => (current.kind === 'check' ? { kind: 'check', check: update(current.check) } : current))

  const updateForm = (update: (form: ReceiptForm) => ReceiptForm, ...keys: string[]) => {
    updateCheck((check) => ({ ...check, form: update(check.form) }))
    setErrors((current) => {
      if (!keys.some((key) => key in current)) return current
      const next = { ...current }
      for (const key of keys) delete next[key]
      return next
    })
  }

  const finish = (done: Done) => {
    setDialog(null)
    setNotice(null)
    setPhase({ kind: 'done', done })
  }

  const pendingDone = (item: CostItem, warnings: CostWarning[], text = `${costTitle(item)} staat bij Te bevestigen.`, tone: Tone = 'success'): Done => ({
    item,
    warnings,
    notice: { tone, text },
  })

  const askDuplicate = (item: CostItem, matches: CostDuplicateMatch[]) =>
    new Promise<boolean>((resolve) =>
      setDialog({
        kind: 'duplicate',
        item,
        matches,
        resolve: (allow) => {
          setDialog(null)
          resolve(allow)
        },
      }),
    )

  const askManual = (item: CostItem, info: CostManualLeading) =>
    new Promise<CostResolve | null>((resolve) =>
      setDialog({
        kind: 'manual',
        item,
        info,
        resolve: (choice) => {
          setDialog(null)
          resolve(choice)
        },
      }),
    )

  /** Alleen bevestigen; de bon is dan al opgeslagen en wordt nooit opnieuw aangemaakt. */
  const confirm = async (item: CostItem, warnings: CostWarning[], initial: ConfirmOptions = {}) => {
    setSaving(true)
    try {
      const outcome = await confirmCost(item.id, { duplicate: (matches) => askDuplicate(item, matches), manual: (info) => askManual(item, info) }, initial)
      if (outcome.kind === 'confirmed') {
        finish({ item: outcome.saved.item, warnings, notice: confirmedNotice(outcome.saved) })
      } else if (outcome.kind === 'busy') {
        setDialog({ kind: 'busy', item, options: outcome.options, warnings })
      } else if (outcome.kind === 'cancelled') {
        finish(pendingDone(item, warnings, `${costTitle(item)} is opgeslagen en staat bij Te bevestigen.`))
      } else if (outcome.kind === 'stale') {
        finish(pendingDone(item, warnings, `${outcome.message} Kijk bij Kosten hoe de bon er nu voor staat.`, 'error'))
      } else {
        const error = outcome.error
        if (isApiError(error) && error.status === 401) return
        const text = isApiError(error) ? purchaseErrorText(error.code, error.message) : 'Bevestigen is mislukt.'
        finish({ item, warnings, notice: { tone: 'error', text: `${text} De bon is opgeslagen en staat bij Te bevestigen.`, upgrade: isApiError(error) && error.code === 'hw_costs_feature_required' } })
      }
    } finally {
      setSaving(false)
      costsChangedElsewhere(userId)
    }
  }

  const save = async (andConfirm: boolean) => {
    if (busyRef.current || phase.kind !== 'check') return
    const check = phase.check
    setNotice(null)
    setRetry(null)
    const result = validateReceipt(check.form, today)
    setWarnings(result.warnings)
    const found = result.ok ? {} : { ...result.errors }
    if (!checked) found.checked = 'Vink aan dat je de gegevens hebt gecontroleerd.'
    setErrors(found)
    if (!result.ok || Object.keys(found).length > 0) {
      setNotice({ tone: 'error', text: 'Niet alles is goed ingevuld. Kijk de gemarkeerde velden na.' })
      return
    }

    busyRef.current = true
    setSaving(true)
    const controller = new AbortController()
    let timedOut = false
    const timer = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, COST_SAVE_TIMEOUT_MS)

    try {
      let saved: ReceiptSaved
      try {
        saved = await costsApi.createReceipt({ ...result.input, receipt_hash: check.hash }, controller.signal)
      } finally {
        window.clearTimeout(timer)
      }
      costsChangedElsewhere(userId)
      const { item, warnings: serverWarnings } = saved
      if (!saved.created && item.status === 'confirmed') {
        finish(pendingDone(item, [], 'Deze bon was al opgeslagen en is bevestigd. De gegevens van toen blijven staan.', 'info'))
      } else if (!saved.created && item.status === 'rejected') {
        finish(pendingDone(item, [], 'Deze bon was al opgeslagen en is geweigerd. De gegevens van toen blijven staan. Heropen hem om hem opnieuw te bekijken.', 'warning'))
      } else if (andConfirm) {
        await confirm(item, serverWarnings)
      } else {
        finish(
          saved.created
            ? pendingDone(item, serverWarnings)
            : pendingDone(item, [], 'Deze bon was al opgeslagen en staat bij Te bevestigen. De gegevens van toen blijven staan.', 'info'),
        )
      }
    } catch (err) {
      if (isApiError(err) && err.status === 401) return
      if (outcomeUnknown(err, timedOut)) {
        setNotice({ tone: 'warning', text: NO_ANSWER_TEXT })
        setRetry(andConfirm)
        return
      }
      if (isApiError(err) && err.code === 'hw_api_rate_limited') {
        setNotice({ tone: 'error', text: RATE_LIMIT_TEXT })
        return
      }
      if (isApiError(err)) {
        setErrors(receiptFieldErrors(err.fields))
        setNotice({ tone: 'error', text: purchaseErrorText(err.code, err.message), upgrade: err.code === 'hw_costs_feature_required' })
        return
      }
      setNotice({ tone: 'error', text: 'Opslaan is mislukt. Probeer het opnieuw.' })
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  const reopen = async (item: CostItem) => {
    if (busyRef.current) return
    busyRef.current = true
    setSaving(true)
    try {
      const saved = await costsApi.reopen(item.id)
      finish(pendingDone(saved.item, [], `${costTitle(saved.item)} staat weer bij Te bevestigen.`))
    } catch (err) {
      if (isApiError(err) && err.status === 401) return
      setNotice({ tone: 'error', text: isApiError(err) ? purchaseErrorText(err.code, err.message) : 'Heropenen is mislukt.' })
    } finally {
      busyRef.current = false
      setSaving(false)
      costsChangedElsewhere(userId)
    }
  }

  /* ---------------------------------------------------------------------
   * Weergave
   * ------------------------------------------------------------------ */

  const noticeBlock = notice && (
    <div className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <p>{notice.text}</p>
      {notice.upgrade && <UpgradeLink />}
      {retry !== null && (
        <button className="button button-primary button-small" type="button" disabled={saving} onClick={() => void save(retry)}>
          Opnieuw proberen
        </button>
      )}
    </div>
  )

  const dialogs = (
    <>
      {dialog?.kind === 'duplicate' && <DuplicateDialog item={dialog.item} matches={dialog.matches} bulk={false} onChoose={dialog.resolve} />}
      {dialog?.kind === 'manual' && <ManualLeadingDialog item={dialog.item} info={dialog.info} bulk={false} onChoose={dialog.resolve} />}
      {dialog?.kind === 'busy' && (
        <BusyDialog
          busy={saving}
          onRetry={() => {
            const { item, options, warnings: kept } = dialog
            setDialog(null)
            void confirm(item, kept, options)
          }}
          onCancel={() => finish(pendingDone(dialog.item, dialog.warnings, `${costTitle(dialog.item)} is opgeslagen en staat bij Te bevestigen.`))}
        />
      )}
    </>
  )

  if (phase.kind === 'done') {
    const { item, notice: doneNotice, warnings: doneWarnings } = phase.done
    const shown = doneWarnings.filter((warning) => warning.message)
    return (
      <main className="content">
        {header}
        <section className="card stack">
          <div className={`alert alert-${doneNotice.tone}`} role={doneNotice.tone === 'error' ? 'alert' : 'status'}>
            <p>{doneNotice.text}</p>
            {doneNotice.upgrade && <UpgradeLink />}
          </div>
          {shown.length > 0 && (
            <div className="alert alert-warning">
              {shown.map((warning, index) => (
                <p key={index}>
                  {warning.message}{' '}
                  {warning.contract_id > 0 && <Link to={`/contracten/${warning.contract_id}`}>Contract {warning.contract_name || 'bekijken'}</Link>}
                </p>
              ))}
            </div>
          )}
          {noticeBlock}
          <div className="button-row">
            <Link className="button button-primary" to={`/kosten?week=${encodeURIComponent(item.week_key)}&status=${item.status}`}>
              Naar Kosten
            </Link>
            {item.status === 'rejected' && (
              <button className="button button-secondary" type="button" disabled={saving} onClick={() => void reopen(item)}>
                {saving ? 'Heropenen…' : 'Heropenen'}
              </button>
            )}
            <button className="button button-secondary" type="button" disabled={saving} onClick={reset}>
              Nog een bon
            </button>
          </div>
        </section>
      </main>
    )
  }

  if (phase.kind === 'reading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Bon lezen…" />
      </main>
    )
  }

  if (phase.kind === 'choose') {
    return (
      <main className="content">
        {header}
        <section className="card stack">
          <p>Maak een foto van de bon of kies een bestand. De foto blijft op je toestel; alleen de gegevens die je controleert worden opgeslagen.</p>
          {!canRecognizeText() && <p className="alert alert-info">{BROWSER_TEXT}</p>}
          {noticeBlock}
          <div className="button-row">
            {scanner && (
              <button className="button button-primary" type="button" onClick={() => void scan()}>
                Bon scannen
              </button>
            )}
            <button className={`button ${scanner ? 'button-secondary' : 'button-primary'}`} type="button" onClick={() => fileRef.current?.click()}>
              Bestand kiezen
            </button>
            <input ref={fileRef} type="file" name="receipt-file" accept={DOCUMENT_ACCEPT} hidden onChange={onFile} />
          </div>
          <p className="field-hint">Een foto (JPG, PNG, HEIC) of een PDF, maximaal 20 MB. Van een PDF wordt alleen de eerste pagina gelezen.</p>
        </section>
      </main>
    )
  }

  /* --- Controleren ----------------------------------------------------- */

  const { check } = phase
  const { form } = check
  const net = linesNetCents(form)
  const minDate = fiveYearsBefore(today)

  const textField = (name: ReceiptTextField, label: string, input: (props: { className?: string; 'aria-invalid'?: true }) => ReactNode) => (
    <div className="field">
      <span className="receipt-label">
        <label htmlFor={`receipt-${name}`}>{label}</label>
        <Mark mark={form.marks[name]} />
      </span>
      {input({ className: markClass(form.marks[name]), 'aria-invalid': errors[name] ? true : undefined })}
      <FieldError message={errors[name]} />
    </div>
  )

  const setText = (name: ReceiptTextField | 'category' | 'description', value: string) => updateForm((f) => setField(f, name, value), name, name === 'total' ? 'lines' : name)
  const setLine = (key: number, name: ReceiptLineField, value: string) => updateForm((f) => setLineField(f, key, name, value), lineErrorKey(key, name), 'lines', 'total')

  return (
    <main className="content">
      {header}

      {check.readNotice && (
        <div className={`alert alert-${check.readNotice.tone}`} role="status">
          <p>{check.readNotice.text}</p>
          <button className="button button-secondary button-small" type="button" onClick={reset}>
            Opnieuw
          </button>
        </div>
      )}
      {check.credit && (
        <div className="alert alert-warning" role="status">
          <p>Dit lijkt een creditbon of retour. Die kun je nog niet als kostenpost opslaan.</p>
        </div>
      )}

      <div className="receipt-check">
        <section className="card receipt-preview" aria-label="De bon">
          {check.preview && !previewFailed ? (
            <img src={check.preview} alt="De gekozen bon" onError={() => setPreviewFailed(true)} />
          ) : (
            <p className="muted">Van dit bestand kan geen voorbeeld worden getoond. Houd de bon zelf bij de hand om te controleren.</p>
          )}
          {check.text.length > 0 && (
            <details>
              <summary>Herkende tekst</summary>
              <pre className="receipt-text">{check.text.join('\n')}</pre>
            </details>
          )}
        </section>

        <section className="card" aria-labelledby="receipt-form-title">
          <h2 id="receipt-form-title">Gegevens controleren</h2>
          {check.notes.length > 0 && (
            <ul className="alert alert-info receipt-notes">
              {check.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <form className="form" onSubmit={(e) => e.preventDefault()} noValidate>
            <div className="form-grid">
              <label className="field">
                <span>Kostensoort</span>
                <select name="category" value={form.category} onChange={(e) => setText('category', e.target.value)} aria-invalid={errors.category ? true : undefined}>
                  <option value="">Kies een kostensoort</option>
                  {COST_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
                <FieldError message={errors.category} />
              </label>

              {textField('date', 'Datum', (props) => (
                <input
                  {...props}
                  id="receipt-date"
                  type="date"
                  name="date"
                  value={form.date}
                  max={today || undefined}
                  min={minDate || undefined}
                  onChange={(e) => setText('date', e.target.value)}
                />
              ))}

              {textField('supplier', 'Leverancier (optioneel)', (props) => (
                <input
                  {...props}
                  id="receipt-supplier"
                  type="text"
                  name="supplier"
                  autoComplete="off"
                  maxLength={RECEIPT_LIMITS.supplier}
                  value={form.supplier}
                  onChange={(e) => setText('supplier', e.target.value)}
                />
              ))}

              {textField('documentNumber', 'Bonnummer (optioneel)', (props) => (
                <input
                  {...props}
                  id="receipt-documentNumber"
                  type="text"
                  name="documentNumber"
                  autoComplete="off"
                  maxLength={RECEIPT_LIMITS.documentNumber}
                  value={form.documentNumber}
                  onChange={(e) => setText('documentNumber', e.target.value)}
                />
              ))}
            </div>

            <fieldset className="receipt-lines">
              <legend>Btw per tarief</legend>
              {form.lines.map((line, index) => (
                <div key={line.key} className="receipt-line" role="group" aria-label={`Btw-regel ${index + 1}`}>
                  <LineInput label="Tarief (%)" name={`rate-${index}`} mark={line.marks.rate} value={line.rate} error={errors[lineErrorKey(line.key, 'rate')]} inputMode="numeric" onChange={(v) => setLine(line.key, 'rate', v)} />
                  <LineInput label="Excl. btw" name={`net-${index}`} mark={line.marks.net} value={line.net} error={errors[lineErrorKey(line.key, 'net')]} onChange={(v) => setLine(line.key, 'net', v)} />
                  <LineInput label="Btw" name={`vat-${index}`} mark={line.marks.vat} value={line.vat} error={errors[lineErrorKey(line.key, 'vat')]} onChange={(v) => setLine(line.key, 'vat', v)} />
                  <button
                    className="button button-link button-small receipt-line-remove"
                    type="button"
                    aria-label={`Btw-regel ${index + 1} verwijderen`}
                    onClick={() => updateForm((f) => removeLine(f, line.key), 'lines', 'total')}
                  >
                    Verwijderen
                  </button>
                </div>
              ))}
              <FieldError message={errors.lines} />
              {form.lines.length < MAX_RECEIPT_LINES && (
                <button className="button button-secondary button-small" type="button" onClick={() => updateForm(addLine)}>
                  Btw-regel toevoegen
                </button>
              )}
            </fieldset>

            {textField('total', 'Totaal incl. btw', (props) => (
              <input
                {...props}
                id="receipt-total"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                name="total"
                placeholder="0,00"
                value={form.total}
                onChange={(e) => setText('total', e.target.value)}
              />
            ))}

            <p className="cost-total" aria-live="polite">
              <span>Telt mee</span>
              <strong>{net === null ? '–' : `${formatCents(net)} excl. btw`}</strong>
            </p>

            <label className="field">
              <span>Omschrijving (optioneel)</span>
              <textarea
                name="description"
                rows={2}
                maxLength={RECEIPT_LIMITS.description}
                value={form.description}
                onChange={(e) => setText('description', e.target.value)}
                aria-invalid={errors.description ? true : undefined}
              />
              <FieldError message={errors.description} />
            </label>

            {warnings.length > 0 && (
              <div className="alert alert-warning" role="status">
                {warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </div>
            )}

            <label className="checkbox">
              <input
                type="checkbox"
                name="checked"
                checked={checked}
                onChange={(e) => {
                  setChecked(e.target.checked)
                  setErrors((current) => {
                    if (!('checked' in current)) return current
                    const next = { ...current }
                    delete next.checked
                    return next
                  })
                }}
              />
              <span>Ik heb de gegevens gecontroleerd</span>
            </label>
            <FieldError message={errors.checked} />

            {noticeBlock}

            <div className="button-row">
              <button className="button button-primary" type="button" disabled={saving || check.credit} onClick={() => void save(true)}>
                {saving ? 'Opslaan…' : 'Opslaan en bevestigen'}
              </button>
              <button className="button button-secondary" type="button" disabled={saving || check.credit} onClick={() => void save(false)}>
                Bewaren in Te bevestigen
              </button>
              <button className="button button-link" type="button" disabled={saving} onClick={reset}>
                Opnieuw
              </button>
            </div>
            <p className="muted small">Bevestigde kosten tellen mee in het weekbedrag. Een bon in Te bevestigen telt pas mee als je hem bevestigt.</p>
          </form>
        </section>
      </div>
      {dialogs}
    </main>
  )
}

function LineInput({
  label,
  name,
  mark,
  value,
  error,
  inputMode = 'decimal',
  onChange,
}: {
  label: string
  name: string
  mark: FieldMark
  value: string
  error: string | undefined
  inputMode?: 'decimal' | 'numeric'
  onChange: (value: string) => void
}) {
  return (
    <div className="field">
      <span className="receipt-label">
        <label htmlFor={`receipt-${name}`}>{label}</label>
        <Mark mark={mark} />
      </span>
      <input
        id={`receipt-${name}`}
        type="text"
        name={name}
        inputMode={inputMode}
        autoComplete="off"
        placeholder={inputMode === 'numeric' ? '21' : '0,00'}
        className={markClass(mark)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
      />
      <FieldError message={error} />
    </div>
  )
}
