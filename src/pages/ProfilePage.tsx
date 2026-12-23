import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { isApiError } from '../api/http'
import { profileApi, type GuidelineRow, type ProfileField, type ProfileOverview } from '../api/profile'
import { FieldError } from '../components/FieldError'
import { FullPageSpinner } from '../components/FullPageSpinner'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: ProfileOverview }

type Notice = { tone: 'error' | 'success'; text: string }

function toneClass(tone: string): string {
  return ['green', 'orange', 'red'].includes(tone) ? `tone-${tone}` : 'tone-neutral'
}

function inputMode(kind: string): 'numeric' | 'decimal' | 'text' {
  if (kind === 'digits' || kind === 'integer') return 'numeric'
  if (kind === 'money' || kind === 'percentage') return 'decimal'
  return 'text'
}

const editValues = (fields: ProfileField[]) => Object.fromEntries(fields.map((field) => [field.key, field.edit_value]))

/** Bedrijfsgegevens bekijken en bewerken, met de KPI-richtlijnen voor het horecatype (zoals op de website). */
export function ProfilePage() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [editing, setEditing] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<Notice | null>(null)
  const [saving, setSaving] = useState(false)
  const saveRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    profileApi
      .get(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'Het bedrijfsprofiel kon niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => () => saveRequest.current?.abort(), [])

  if (load.kind === 'loading') {
    return (
      <main className="content">
        <div className="page-header">
          <h1>Bedrijfsprofiel</h1>
        </div>
        <FullPageSpinner label="Bedrijfsprofiel laden…" />
      </main>
    )
  }

  if (load.kind === 'error') {
    return (
      <main className="content">
        <div className="page-header">
          <h1>Bedrijfsprofiel</h1>
        </div>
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

  const { data } = load

  const startEditing = () => {
    setValues(editValues(data.fields))
    setFieldErrors({})
    setNotice(null)
    setEditing(true)
  }

  const cancel = () => {
    saveRequest.current?.abort()
    setSaving(false)
    setFieldErrors({})
    setNotice(null)
    setEditing(false)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    saveRequest.current?.abort()
    const controller = new AbortController()
    saveRequest.current = controller
    setSaving(true)
    setNotice(null)
    setFieldErrors({})

    profileApi
      .save(values, controller.signal)
      .then((saved) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data: saved })
        setEditing(false)
        setNotice({ tone: 'success', text: saved.message || 'Bedrijfsprofiel is opgeslagen.' })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setFieldErrors(isApiError(err) ? (err.fields ?? {}) : {})
        setNotice({ tone: 'error', text: isApiError(err) ? err.message : 'Het bedrijfsprofiel kon niet worden opgeslagen.' })
      })
      .finally(() => {
        if (!controller.signal.aborted) setSaving(false)
      })
  }

  const setValue = (key: string, value: string) => {
    setValues((current) => ({ ...current, [key]: value }))
    setFieldErrors((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  return (
    <main className="content">
      <div className="page-header">
        <h1>Bedrijfsprofiel</h1>
      </div>

      {notice && (
        <p className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {data.fields.length === 0 ? (
        <section className="card">
          <h2>Geen profielgegevens</h2>
          <p className="muted">Er zijn op dit moment geen profielvelden beschikbaar.</p>
          <button className="button button-secondary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
            Opnieuw proberen
          </button>
        </section>
      ) : editing ? (
        <section className="card">
          <h2>Bedrijfsgegevens bewerken</h2>
          <form className="form" onSubmit={submit} noValidate>
            <div className="form-grid">
              {data.fields.map((field) => (
                <label key={field.key} className="field">
                  <span>{field.label}</span>
                  {field.kind === 'select' ? (
                    <select name={field.key} value={values[field.key] ?? ''} aria-invalid={!!fieldErrors[field.key]} onChange={(e) => setValue(field.key, e.target.value)}>
                      {field.options.map((option) => (
                        <option key={option.key} value={option.key}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      name={field.key}
                      type="text"
                      autoComplete="off"
                      inputMode={inputMode(field.kind)}
                      maxLength={field.maxlength ?? undefined}
                      placeholder={field.placeholder || undefined}
                      value={values[field.key] ?? ''}
                      aria-invalid={!!fieldErrors[field.key]}
                      onChange={(e) => setValue(field.key, e.target.value)}
                    />
                  )}
                  <FieldError message={fieldErrors[field.key]} />
                </label>
              ))}
            </div>
            <div className="button-row">
              <button className="button button-primary" type="submit" disabled={saving}>
                {saving ? 'Opslaan…' : 'Wijzigingen opslaan'}
              </button>
              <button className="button button-secondary" type="button" onClick={cancel}>
                Annuleren
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section className="card">
          <h2>Bedrijfsgegevens</h2>
          <dl className="details profile-details">
            {data.fields.map((field) => (
              <div key={field.key}>
                <dt>{field.label}</dt>
                <dd>{field.display_value || <span className="muted">Niet ingevuld</span>}</dd>
              </div>
            ))}
          </dl>
          <div className="button-row">
            <button className="button button-primary" type="button" onClick={startEditing}>
              Bedrijfsprofiel bewerken
            </button>
          </div>
        </section>
      )}

      <Guidelines data={data} />
    </main>
  )
}

function Guidelines({ data }: { data: ProfileOverview }) {
  const { guidelines } = data
  if (guidelines.rows.length === 0) return null

  return (
    <section className="card">
      <h2>KPI-richtlijnen</h2>
      <p className="muted small">
        {guidelines.type_label} richtlijnen{guidelines.has_latest_entry ? ' op basis van je laatste invoer' : ''}.
      </p>
      <ul className="guideline-legend" aria-label="Kleurindicaties">
        <li className="tone-green">Binnen richtlijn</li>
        <li className="tone-orange">Dicht bij de grens</li>
        <li className="tone-red">Buiten richtlijn</li>
      </ul>
      <ul className="stack">
        {guidelines.rows.map((row) => (
          <GuidelineCard key={row.key} row={row} />
        ))}
      </ul>
    </section>
  )
}

function GuidelineCard({ row }: { row: GuidelineRow }) {
  const { scale } = row
  const style = {
    '--green-start': `${scale.green_start}%`,
    '--green-end': `${scale.green_end}%`,
    '--orange-start': `${scale.orange_start}%`,
    '--orange-end': `${scale.orange_end}%`,
    '--red-start': `${scale.red_start}%`,
    '--red-end': `${scale.red_end}%`,
    '--marker': `${scale.marker}%`,
  } as CSSProperties

  return (
    <li className={`signal guideline ${toneClass(row.tone)}`}>
      <strong>{row.label}</strong>
      <div className="guideline-values">
        <span>
          <small className="muted">Huidig</small>
          <b>{row.current_label}</b>
          <small>{row.difference}</small>
        </span>
        <span>
          <small className="muted">Richtlijn</small>
          <b>{row.guideline_label}</b>
        </span>
      </div>
      {row.current !== null && (
        <div
          className="guideline-scale"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={scale.marker}
          aria-valuetext={`${row.current_label} ten opzichte van ${row.guideline_label}`}
          style={style}
        >
          <span />
        </div>
      )}
      <p>
        <span className={`badge ${toneClass(row.tone)}`}>{row.status}</span> {row.guidance}
      </p>
      <details className="advice-reasons">
        <summary>Uitleg</summary>
        <p>
          <b>Betekenis:</b> {row.meaning}
        </p>
        <p>
          <b>Waarom belangrijk:</b> {row.importance}
        </p>
        <p>{row.calculation}</p>
      </details>
    </li>
  )
}
