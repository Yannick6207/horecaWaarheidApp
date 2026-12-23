import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { isApiError } from '../api/http'
import { subscriptionApi, type AddonsOverview, type Plan, type PlansOverview } from '../api/subscription'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { sitePage } from '../config'
import { isSiteUrl, openExternal } from '../native/openExternal'
import { canShowPurchaseOptions } from '../native/purchaseLinks'
import { BackLink } from '../components/BackLink'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; plans: PlansOverview; addons: AddonsOverview }

/** URL van de server als die op de eigen website staat, anders de vaste pagina. */
const siteUrl = (url: string, fallback: string) => (isSiteUrl(url) ? url : fallback)

/**
 * Pakketten en extra capaciteit, zoals de pagina Abonnementen en het blok
 * Extra capaciteit op de website, maar alleen om te lezen: "Kies pakket" en
 * "Bijkopen" openen de website (besluit open vraag 2). Alleen in de browser
 * en Tauri; op iOS en Android gaat dit scherm terug naar Mijn abonnement.
 */
export function PlansPage() {
  if (!canShowPurchaseOptions()) return <Navigate to="/abonnement" replace />
  return <Plans />
}

function Plans() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ kind: 'loading' })

    Promise.all([subscriptionApi.plans(controller.signal), subscriptionApi.addons(controller.signal)])
      .then(([plans, addons]) => {
        if (controller.signal.aborted) return
        setLoad({ kind: 'ready', plans, addons })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
        setLoad({ kind: 'error', message: isApiError(err) ? err.message : 'De pakketten konden niet geladen worden.' })
      })

    return () => controller.abort()
  }, [reloadKey])

  // /abonnement/pakketten#extra-capaciteit springt naar dat blok zodra het geladen is.
  const { hash } = useLocation()
  const ready = load.kind === 'ready'
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [ready, hash])

  const retry = () => setReloadKey((k) => k + 1)

  const header = (
    <>
      <BackLink to="/abonnement">
        Mijn abonnement
      </BackLink>
      <div className="page-header">
        <h1>Pakketten</h1>
      </div>
    </>
  )

  if (load.kind === 'loading') {
    return (
      <main className="content">
        {header}
        <FullPageSpinner label="Pakketten laden…" />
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

  const { plans, addons } = load
  const plansUrl = siteUrl(plans.manage_url, sitePage('abonnementen'))
  const addonsUrl = siteUrl(addons.manage_url, `${sitePage('mijn-abonnement')}#extra-capaciteit`)

  return (
    <main className="content">
      {header}
      <p className="alert alert-info">
        Kiezen en afrekenen gaan via de website. Daar log je in met hetzelfde account; daarna zie je de wijziging ook in de app.
      </p>

      {plans.plans.length === 0 ? (
        <section className="card">
          <h2>Geen pakketten</h2>
          <p className="muted">Er zijn op dit moment geen pakketten beschikbaar.</p>
          <button className="button button-secondary" type="button" onClick={retry}>
            Opnieuw proberen
          </button>
        </section>
      ) : (
        <div className="plan-list">
          {plans.plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} onChoose={() => void openExternal(plansUrl)} />
          ))}
        </div>
      )}

      <section className="card" id="extra-capaciteit" aria-labelledby="bijkopen-title">
        <h2 id="bijkopen-title">Extra capaciteit</h2>
        {addons.intro && <p className="muted small">{addons.intro}</p>}
        {!addons.available ? (
          <>
            <p className="alert alert-warning">{addons.message || 'Bijkopen kan niet met je huidige pakket.'}</p>
            <button className="button button-primary" type="button" onClick={() => void openExternal(plansUrl)}>
              Upgrade abonnement
            </button>
          </>
        ) : (
          <ul className="list">
            {addons.products.map((product) => (
              <li key={product.key} className="list-row">
                <span>
                  <strong>{product.label}</strong>
                  <small className="muted usage-description">{product.amount_label}</small>
                </span>
                <button
                  className="button button-secondary button-small"
                  type="button"
                  aria-label={`${product.label} bijkopen op de website`}
                  onClick={() => void openExternal(addonsUrl)}
                >
                  Bijkopen
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}

function PlanCard({ plan, onChoose }: { plan: Plan; onChoose: () => void }) {
  // Open vraag 16e: de eerste features_visible functies, de rest achter "+N meer".
  const [expanded, setExpanded] = useState(false)
  const more = Math.max(0, plan.features.length - plan.features_visible)
  const features = expanded ? plan.features : plan.features.slice(0, plan.features_visible)
  return (
    <article className={`card plan-card${plan.current ? ' plan-current' : ''}`} aria-labelledby={`plan-${plan.id}`}>
      <div className="plan-head">
        <h2 id={`plan-${plan.id}`}>{plan.name}</h2>
        {plan.popular && <span className="badge tone-orange">Meest gekozen</span>}
        {plan.current && <span className="badge tone-green">Huidig pakket</span>}
      </div>
      <strong className="plan-price">{plan.price_label}</strong>
      {plan.target && <p className="muted">{plan.target}</p>}
      {plan.features.length > 0 && (
        <ul className="plan-features" id={`plan-${plan.id}-features`}>
          {features.map((feature) => (
            <li key={feature.key}>{feature.label}</li>
          ))}
        </ul>
      )}
      {more > 0 && (
        <button
          className="plan-more"
          type="button"
          aria-expanded={expanded}
          aria-controls={`plan-${plan.id}-features`}
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? 'Minder tonen' : `+${more} meer`}
        </button>
      )}
      {plan.limit_labels.length > 0 && (
        <ul className="plan-limits small">
          {plan.limit_labels.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      )}
      {plan.current ? (
        <Link className="button button-secondary" to="/abonnement">
          Huidig pakket
        </Link>
      ) : (
        <button className="button button-primary" type="button" aria-label={`Kies ${plan.name} op de website`} onClick={onChoose}>
          Kies pakket
        </button>
      )}
    </article>
  )
}
