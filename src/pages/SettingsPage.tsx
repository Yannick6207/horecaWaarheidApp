import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { isApiError } from '../api/http'
import {
  settingsApi,
  type ExportInput,
  type ExportSettings,
  type MailStatus,
  type NotificationInput,
  type NotificationSettings,
  type SecurityInput,
  type SecuritySettings,
  type SettingsOverview,
} from '../api/settings'
import { FullPageSpinner } from '../components/FullPageSpinner'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: SettingsOverview }

type Notice = { tone: 'error' | 'success'; text: string }

/**
 * Meldingen, beveiliging en export-instellingen, zoals de drie pagina's onder
 * Instellingen op de website. Elk blok slaat apart op, net als op de website.
 * De sessietime-out staat er bewust niet in (open vraag 5): die geldt alleen
 * voor de website en wordt daar nergens toegepast.
 */
export function SettingsPage() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    settingsApi
      .get(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', data })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De instellingen konden niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  // Een link als /instellingen#export springt naar dat blok zodra het geladen is.
  const { hash } = useLocation()
  const ready = load.kind === 'ready'
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [ready, hash])

  const onSaved = useCallback((data: SettingsOverview) => setLoad({ kind: 'ready', data }), [])
  const retry = () => setReloadKey((k) => k + 1)

  const header = (
    <div className="page-header">
      <h1>Instellingen</h1>
    </div>
  )

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Instellingen laden…" />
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
          <button className="button button-primary" type="button" onClick={retry}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  const { data } = load

  if (!data.notifications && !data.security && !data.export) {
    return (
      <main className="content">
        {header}
        <section className="card">
          <h2>Geen instellingen</h2>
          <p className="muted">Er zijn op dit moment geen instellingen beschikbaar.</p>
          <button className="button button-secondary" type="button" onClick={retry}>
            Opnieuw proberen
          </button>
        </section>
      </main>
    )
  }

  return (
    <main className="content">
      {header}
      {data.notifications && <NotificationsCard settings={data.notifications} onSaved={onSaved} />}
      {data.security && <SecurityCard settings={data.security} onSaved={onSaved} />}
      {data.export && <ExportCard settings={data.export} onSaved={onSaved} />}
    </main>
  )
}

/** Opslaan van één blok: afbreken bij een nieuw verzoek of bij weggaan, melding per blok. */
function useSave<T>(save: (input: T, signal: AbortSignal) => Promise<SettingsOverview>, onSaved: (data: SettingsOverview) => void, fallback: string) {
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  const submit = (input: T) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setSaving(true)
    setNotice(null)

    save(input, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        onSaved(data)
        setNotice({ tone: 'success', text: data.message || fallback })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return
        setNotice({ tone: 'error', text: isApiError(err) ? err.message : 'De instellingen konden niet worden opgeslagen.' })
      })
      .finally(() => {
        if (!controller.signal.aborted) setSaving(false)
      })
  }

  return { saving, notice, submit }
}

function SettingsCard({
  id,
  title,
  intro,
  notice,
  saving,
  saveLabel,
  onSubmit,
  extraActions,
  children,
}: {
  id: string
  title: string
  intro: string
  notice: Notice | null
  saving: boolean
  saveLabel: string
  onSubmit: () => void
  extraActions?: ReactNode
  children: ReactNode
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }

  return (
    <section className="card settings-card" id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className="muted small">{intro}</p>
      <form className="form" onSubmit={submit} noValidate>
        {children}
        {notice && (
          <p className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
            {notice.text}
          </p>
        )}
        <div className="button-row">
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? 'Opslaan…' : saveLabel}
          </button>
          {extraActions}
        </div>
      </form>
    </section>
  )
}

function Toggle({ name, checked, onChange, title, text }: { name: string; checked: boolean; onChange: (checked: boolean) => void; title: string; text: string }) {
  return (
    <label className="checkbox setting-toggle">
      <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
    </label>
  )
}

function Choice({ name, label, value, options, onChange }: { name: string; label: string; value: string; options: { key: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select name={name} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * Startwaarde van een keuzelijst. Is de opgeslagen waarde geen keuze, dan staat
 * op de website (door de browser) de eerste optie gekozen; hier ook.
 */
const pick = (value: string, options: { key: string }[]) => (options.some((option) => option.key === value) ? value : (options[0]?.key ?? value))

/** Status van de laatste mail. De SMTP-uitleg van de website bij "Niet verzonden" is voor de beheerder, niet voor de klant. */
function MailStatusLine({ title, mail }: { title: string; mail: MailStatus | null }) {
  if (!mail) return null

  return (
    <div className="mail-status">
      <strong>{title}</strong>
      <span>
        {mail.label}
        {mail.time_label ? ` op ${mail.time_label}` : ''}
      </span>
      {mail.hint && mail.status !== 'failed' && <small className="muted">{mail.hint}</small>}
    </div>
  )
}

function NotificationsCard({ settings, onSaved }: { settings: NotificationSettings; onSaved: (data: SettingsOverview) => void }) {
  const [values, setValues] = useState<NotificationInput>({
    kpi: settings.kpi,
    contracts: settings.contracts,
    advice: settings.advice,
    frequency: pick(settings.frequency, settings.frequency_options),
  })
  const { saving, notice, submit } = useSave(settingsApi.saveNotifications, onSaved, 'Meldingsvoorkeuren zijn opgeslagen.')
  const update = (patch: Partial<NotificationInput>) => setValues((current) => ({ ...current, ...patch }))

  return (
    <SettingsCard
      id="meldingen"
      title="Meldingen"
      intro="Beheer waarschuwingen over KPI's, contracten en adviezen."
      notice={notice}
      saving={saving}
      saveLabel="Meldingen opslaan"
      onSubmit={() => submit(values)}
    >
      <Toggle
        name="kpi"
        checked={values.kpi}
        onChange={(kpi) => update({ kpi })}
        title="KPI-waarschuwingen"
        text="Ontvang meldingen als inkoopkosten, personeelskosten, huur of nettowinst buiten de richtlijn vallen."
      />
      <Toggle
        name="contracts"
        checked={values.contracts}
        onChange={(contracts) => update({ contracts })}
        title="Contractmeldingen"
        text="Ontvang herinneringen over contractrisico's, looptijden en einddatums."
      />
      <Toggle
        name="advice"
        checked={values.advice}
        onChange={(advice) => update({ advice })}
        title="Nieuwe adviezen"
        text="Krijg een melding wanneer Horecawaarheid nieuwe automatische aanbevelingen maakt."
      />
      <Choice name="frequency" label="E-mail frequentie" value={values.frequency} options={settings.frequency_options} onChange={(frequency) => update({ frequency })} />
      <MailStatusLine title="Laatste KPI-mail" mail={settings.last_kpi_mail} />
    </SettingsCard>
  )
}

function SecurityCard({ settings, onSaved }: { settings: SecuritySettings; onSaved: (data: SettingsOverview) => void }) {
  const [values, setValues] = useState<SecurityInput>({ login_email: settings.login_email, two_factor: settings.two_factor })
  const { saving, notice, submit } = useSave(settingsApi.saveSecurity, onSaved, 'Beveiligingsvoorkeuren zijn opgeslagen.')
  const update = (patch: Partial<SecurityInput>) => setValues((current) => ({ ...current, ...patch }))

  return (
    <SettingsCard
      id="beveiliging"
      title="Beveiliging"
      intro="Beheer loginmeldingen en tweestapsverificatie."
      notice={notice}
      saving={saving}
      saveLabel="Beveiliging opslaan"
      onSubmit={() => submit(values)}
    >
      <Toggle
        name="login_email"
        checked={values.login_email}
        onChange={(login_email) => update({ login_email })}
        title="Loginmeldingen per e-mail"
        text="Ontvang een waarschuwing per e-mail bij elke nieuwe aanmelding, ook in de app."
      />
      <Toggle
        name="two_factor"
        checked={values.two_factor}
        onChange={(two_factor) => update({ two_factor })}
        title="Tweestapsverificatie per e-mail"
        text="Vraag na je wachtwoord ook een eenmalige verificatiecode per e-mail."
      />
      <p className="muted small">
        Als tweestapsverificatie aan staat, verloopt inloggen via wachtwoord plus een 6-cijferige code die 10 minuten geldig is. In de app geldt dat vanaf de
        volgende keer dat je inlogt.
      </p>
      <MailStatusLine title="Laatste 2FA-mail" mail={settings.last_two_factor_mail} />
      <MailStatusLine title="Laatste loginmail" mail={settings.last_login_mail} />
    </SettingsCard>
  )
}

function ExportCard({ settings, onSaved }: { settings: ExportSettings; onSaved: (data: SettingsOverview) => void }) {
  const [values, setValues] = useState<ExportInput>({
    default_period: pick(settings.default_period, settings.period_options),
    default_format: pick(settings.default_format, settings.format_options),
    include_financials: settings.include_financials,
    include_contracts: settings.include_contracts,
    include_advices: settings.include_advices,
  })
  const { saving, notice, submit } = useSave(settingsApi.saveExport, onSaved, 'Exportvoorkeuren zijn opgeslagen.')
  const update = (patch: Partial<ExportInput>) => setValues((current) => ({ ...current, ...patch }))

  return (
    <SettingsCard
      id="export"
      title="Export-instellingen"
      intro="Kies standaardperiode, rapportformaat en exportinhoud."
      notice={notice}
      saving={saving}
      saveLabel="Exportvoorkeuren opslaan"
      onSubmit={() => submit(values)}
      extraActions={
        <Link className="button button-secondary" to="/rapporten/export">
          Data exporteren
        </Link>
      }
    >
      <Choice
        name="default_period"
        label="Standaard periode"
        value={values.default_period}
        options={settings.period_options}
        onChange={(default_period) => update({ default_period })}
      />
      <Choice
        name="default_format"
        label="Standaard rapportformaat"
        value={values.default_format}
        options={settings.format_options}
        onChange={(default_format) => update({ default_format })}
      />
      <Toggle
        name="include_financials"
        checked={values.include_financials}
        onChange={(include_financials) => update({ include_financials })}
        title="Financiële invoeren meenemen"
        text="Voeg omzet, kosten en KPI-data toe aan exports."
      />
      <Toggle
        name="include_contracts"
        checked={values.include_contracts}
        onChange={(include_contracts) => update({ include_contracts })}
        title="Contractgegevens meenemen"
        text="Voeg contractoverzicht en risico-indicatie toe aan exports."
      />
      <Toggle
        name="include_advices"
        checked={values.include_advices}
        onChange={(include_advices) => update({ include_advices })}
        title="Adviezen meenemen"
        text="Voeg automatische aanbevelingen toe aan exports."
      />
    </SettingsCard>
  )
}
