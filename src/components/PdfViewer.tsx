import { useEffect, useRef, useState } from 'react'
import { isApiError } from '../api/http'
import { renderPdf } from '../lib/pdfRender'
import { FullPageSpinner } from './FullPageSpinner'

type State = { kind: 'loading' } | { kind: 'error'; message: string; retry: boolean } | { kind: 'ready'; pageCount: number } | { kind: 'signed-out' }

/**
 * Haalt een PDF op via `load` en toont de pagina's. Niets wordt opgeslagen of
 * gedownload. Na een 401 toont hij niets (AuthContext stuurt naar /login).
 */
export function PdfViewer({ load, label }: { load: (signal: AbortSignal) => Promise<ArrayBuffer>; label: string }) {
  const pagesRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const container = pagesRef.current
    let destroy: (() => void) | undefined
    setState({ kind: 'loading' })

    load(controller.signal)
      .then(async (data) => {
        if (controller.signal.aborted || !container) return
        container.replaceChildren()
        const rendered = await renderPdf(data, container, () => controller.signal.aborted)
        destroy = rendered.destroy
        if (controller.signal.aborted) {
          rendered.destroy()
          return
        }
        setState({ kind: 'ready', pageCount: rendered.pageCount })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (isApiError(err) && err.status === 401) {
          setState({ kind: 'signed-out' })
          return
        }
        container?.replaceChildren()
        setState({
          kind: 'error',
          message: isApiError(err) ? err.message : 'Het document kon niet worden weergegeven.',
          // Geen knop bij een document dat er niet is (404) of geen preview heeft (422).
          retry: !(isApiError(err) && (err.status === 404 || err.status === 422)),
        })
      })

    return () => {
      controller.abort()
      destroy?.()
      container?.replaceChildren()
    }
  }, [load, reloadKey])

  return (
    <section className="card pdf-viewer" aria-label={label} aria-busy={state.kind === 'loading'}>
      {state.kind === 'loading' && <FullPageSpinner label="Document laden…" />}
      {state.kind === 'error' && (
        <>
          <p className="alert alert-error" role="alert">
            {state.message}
          </p>
          {state.retry && (
            <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
              Opnieuw proberen
            </button>
          )}
        </>
      )}
      {state.kind === 'ready' && (
        <p className="list-sub" role="status">
          {state.pageCount === 1 ? '1 pagina' : `${state.pageCount} pagina’s`}
        </p>
      )}
      <div ref={pagesRef} className="pdf-pages" />
    </section>
  )
}
