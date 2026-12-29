import { lazy, Suspense, type ComponentType } from 'react'
import { FullPageSpinner } from './FullPageSpinner'

/** Als het los geladen stuk niet binnenkomt (offline, of na een nieuwe versie op de website). */
// eslint-disable-next-line react-refresh/only-export-components -- alleen intern, als terugval
function LoadFailed() {
  return (
    <main className="content">
      <section className="card">
        <p className="alert alert-error" role="alert">
          Dit scherm kon niet geladen worden. Controleer je verbinding en probeer het opnieuw.
        </p>
        <button className="button button-primary" type="button" onClick={() => window.location.reload()}>
          Opnieuw laden
        </button>
      </section>
    </main>
  )
}

/**
 * Een scherm dat apart wordt geladen (eigen chunk), zodat de hoofdbundel
 * kleiner blijft. load geeft de module, pick het component met een naam.
 */
export function lazyPage<M>(load: () => Promise<M>, pick: (module: M) => ComponentType, label: string): ComponentType {
  const Page = lazy<ComponentType>(() =>
    load().then(
      (module) => ({ default: pick(module) }),
      () => ({ default: LoadFailed }),
    ),
  )
  return function LazyPage() {
    return (
      <Suspense
        fallback={
          <main className="content">
            <FullPageSpinner label={label} />
          </main>
        }
      >
        <Page />
      </Suspense>
    )
  }
}
