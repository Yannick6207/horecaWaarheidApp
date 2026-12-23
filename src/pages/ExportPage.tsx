import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { exportsApi, type ExportFormat, type ExportOptions, type ExportSelection, type ExportTemplate } from '../api/exports'
import { isApiError } from '../api/http'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { sitePage } from '../config'
import { isSiteUrl } from '../native/openExternal'
import { saveExport } from '../native/saveExport'
import { getPlatform } from '../platform'
import { UpgradeLink } from '../components/UpgradeLink'
import { MOBILE_NOTICES, purchaseErrorText, purchaseNoticeText } from '../native/purchaseLinks'
import { BackLink } from '../components/BackLink'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; options: ExportOptions }

type Notice = { tone: 'error' | 'info' | 'success'; text: string; upgrade?: boolean }

type Busy = 'download' | 'mail' | null

/** De export-instellingen kunnen current_quarter/current_year bevatten: dezelfde periode als quarter/year. */
const PERIOD_ALIASES: Record<string, string> = { current_quarter: 'quarter', current_year: 'year' }

const PARTS = [
  { key: 'include_financials', label: 'Financiële gegevens' },
  { key: 'include_contracts', label: 'Contracten' },
  { key: 'include_advices', label: 'Adviezen' },
] as const

/** Startkeuze uit de export-instellingen, met een beschikbaar formaat als dat kan. */
function initialSelection(options: ExportOptions): ExportSelection {
  const { defaults, formats, periods } = options
  const preferred = formats.find((f) => f.key === defaults.format)
  const format = preferred?.available ? preferred.key : (formats.find((f) => f.available)?.key ?? preferred?.key ?? formats[0]?.key ?? 'pdf')
  const alias = PERIOD_ALIASES[defaults.period] ?? defaults.period
  const period = periods.some((p) => p.key === alias) ? alias : (periods[0]?.key ?? alias)
  return { ...defaults, format, period, template: 'default' }
}

/** Upgradelink van de server als die op de eigen website staat, anders de abonnementenpagina. */
function upgradeUrl(url: unknown): string {
  return typeof url === 'string' && isSiteUrl(url) ? url : sitePage('abonnementen')
}

/** Export van rapport en gegevens als PDF, Excel, CSV of JSON, en de PDF mailen (zoals op de website). */
export function ExportPage() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [selection, setSelection] = useState<ExportSelection | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [noticeUpgradeUrl, setNoticeUpgradeUrl] = useState<string>('')
  const [confirmMail, setConfirmMail] = useState(false)
  // Lopende download of mail; afbreken als het scherm sluit.
  const action = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    exportsApi
      .options(controller.signal)
      .then((options) => {
        if (controller.signal.aborted) return
        setSelection(initialSelection(options))
        setLoad({ kind: 'ready', options })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De exportopties konden niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => () => action.current?.abort(), [])

  const startAction = (kind: Exclude<Busy, null>): AbortController => {
    action.current?.abort()
    const controller = new AbortController()
    action.current = controller
    setBusy(kind)
    setNotice(null)
    return controller
  }

  /** Meldingen bij een mislukte download of mail. Na een 401 niets tonen. */
  const showError = (err: unknown, fallback: string, upgradeFallback: string) => {
    if (isApiError(err) && err.status === 401) return
    if (isApiError(err) && err.code === 'hw_export_feature_required') {
      setNoticeUpgradeUrl(upgradeUrl(err.details?.upgrade_url ?? upgradeFallback))
      setNotice({ tone: 'error', text: purchaseErrorText(err.code, err.message), upgrade: true })
      return
    }
    if (isApiError(err) && err.status === 429) {
      setNotice({ tone: 'error', text: err.message || 'Te veel exportaanvragen. Probeer het zo opnieuw.' })
      return
    }
    setNotice({ tone: 'error', text: isApiError(err) ? err.message : fallback })
  }

  if (load.kind === 'loading') {
    return (
      <main className="content">
        <ReportsBackLink />
        <FullPageSpinner label="Exportopties laden…" />
      </main>
    )
  }

  if (load.kind === 'error') {
    return (
      <main className="content">
        <ReportsBackLink />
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

  const { options } = load

  if (!selection || options.formats.length === 0 || options.periods.length === 0) {
    return (
      <main className="content">
        <ReportsBackLink />
        <div className="page-header">
          <h1>Exporteren</h1>
        </div>
        <section className="card">
          <h2>Geen exportopties</h2>
          <p className="muted">Er zijn op dit moment geen exportformaten beschikbaar.</p>
          <button className="button button-secondary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const format = options.formats.find((f) => f.key === selection.format)
  const pdf = options.formats.find((f) => f.key === 'pdf')
  const isPdf = selection.format === 'pdf'
  const mailTemplate: ExportTemplate = isPdf ? selection.template : 'default'
  const mailTemplateLabel = options.templates.find((t) => t.key === mailTemplate)?.label ?? 'Maandrapport'
  const platform = getPlatform()
  const shares = platform === 'capacitor-ios' || platform === 'capacitor-android'

  const update = (patch: Partial<ExportSelection>) => {
    setSelection({ ...selection, ...patch })
    setNotice(null)
  }

  const download = () => {
    const controller = startAction('download')
    exportsApi
      .download(selection, controller.signal)
      .then(async (file) => {
        if (controller.signal.aborted) return
        const result = await saveExport(file)
        if (controller.signal.aborted) return
        if (result === 'saved') setNotice({ tone: 'success', text: `Opgeslagen: ${file.filename}` })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        showError(err, 'Het bestand kon niet worden opgeslagen.', options.upgrade_url)
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(null)
      })
  }

  const mail = () => {
    setConfirmMail(false)
    const controller = startAction('mail')
    exportsApi
      .mail({ ...selection, template: mailTemplate }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setNotice({ tone: 'success', text: `Het rapport is verzonden naar ${result.email || options.email}.` })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        showError(err, 'Het rapport kon niet worden verzonden. Probeer het later opnieuw.', options.upgrade_url)
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(null)
      })
  }

  return (
    <main className="content">
      <ReportsBackLink />
      <div className="page-header">
        <h1>Exporteren</h1>
      </div>

      <section className="card">
        <h2>Formaat</h2>
        <div className="segmented" role="radiogroup" aria-label="Formaat">
          {options.formats.map((f) => (
            <button
              key={f.key}
              type="button"
              role="radio"
              aria-checked={selection.format === f.key}
              className={selection.format === f.key ? 'active' : ''}
              onClick={() => update({ format: f.key as ExportFormat })}
            >
              {f.label}
              {!f.available && (
                <>
                  <span aria-hidden="true"> 🔒</span>
                  <span className="visually-hidden"> (niet in je abonnement)</span>
                </>
              )}
            </button>
          ))}
        </div>
        {format && !format.available && (
          <div className="alert alert-warning">
            <p>{purchaseNoticeText(format.upgrade_message || 'Dit formaat zit niet in je abonnement.', MOBILE_NOTICES.formatNotInPlan)}</p>
            <UpgradeLink label="Bekijk abonnementen" url={options.upgrade_url} />
          </div>
        )}

        {isPdf && options.templates.length > 0 && (
          <>
            <h3>Sjabloon</h3>
            <div className="segmented" role="radiogroup" aria-label="Sjabloon">
              {options.templates.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="radio"
                  aria-checked={selection.template === t.key}
                  className={selection.template === t.key ? 'active' : ''}
                  onClick={() => update({ template: t.key as ExportTemplate })}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </>
        )}

        <label className="field">
          <span>Periode</span>
          <select value={selection.period} onChange={(e) => update({ period: e.target.value })}>
            {options.periods.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="export-parts">
          <legend>Wat zit erin</legend>
          {PARTS.map((part) => (
            <label key={part.key} className="checkbox">
              <input type="checkbox" checked={selection[part.key]} onChange={(e) => update({ [part.key]: e.target.checked })} />
              <span>{part.label}</span>
            </label>
          ))}
        </fieldset>
        <p className="muted small">
          De standaardkeuzes komen uit je <Link to="/instellingen#export">export-instellingen</Link>.
        </p>
      </section>

      {notice && (
        <div className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          <p>{notice.text}</p>
          {notice.upgrade && (
            <UpgradeLink label="Bekijk abonnementen" url={noticeUpgradeUrl} />
          )}
        </div>
      )}

      <section className="card">
        <div className="button-row">
          <button className="button button-primary" type="button" disabled={busy !== null || !format?.available} onClick={download}>
            {busy === 'download' ? 'Bezig…' : shares ? 'Delen' : 'Downloaden'}
          </button>
          <button className="button button-secondary" type="button" disabled={busy !== null || !pdf?.available} onClick={() => setConfirmMail(true)}>
            {busy === 'mail' ? 'Versturen…' : 'Mail rapport'}
          </button>
        </div>
        <p className="muted small">
          Mail rapport stuurt altijd een PDF ({mailTemplateLabel}) naar {options.email || 'je e-mailadres'}.
          {pdf && !pdf.available && ' PDF zit niet in je abonnement.'}
        </p>
      </section>

      {confirmMail && <ConfirmMailDialog email={options.email} template={mailTemplateLabel} onConfirm={mail} onCancel={() => setConfirmMail(false)} />}
    </main>
  )
}

function ReportsBackLink() {
  return (
    <BackLink to="/rapporten">
      Rapporten
    </BackLink>
  )
}

function ConfirmMailDialog({ email, template, onConfirm, onCancel }: { email: string; template: string; onConfirm: () => void; onCancel: () => void }) {
  const cancelButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelButton.current?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onCancel()
  }

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="mail-title" aria-describedby="mail-text">
        <h2 id="mail-title">Rapport mailen?</h2>
        <p id="mail-text">
          We sturen het rapport ({template}) als PDF naar <strong>{email || 'het e-mailadres van je account'}</strong>.
        </p>
        <div className="stack">
          <button className="button button-primary" type="button" onClick={onConfirm}>
            Versturen
          </button>
          <button ref={cancelButton} className="button button-secondary" type="button" onClick={onCancel}>
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}
