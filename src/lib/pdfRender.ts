/**
 * PDF tonen met pdf.js, in canvassen, zonder het bestand op te slaan.
 *
 * - Android-WebView kan zelf geen PDF tonen, en de website blokkeert downloaden
 *   bewust: daarom tekent de app de pagina's zelf. De bytes blijven in het geheugen.
 * - pdf.js wordt pas geladen als er een PDF getoond wordt (eigen chunk).
 * - De legacy-build werkt ook in oudere WebViews (iOS vóór 17.4, oudere Android).
 * - Geen tekst- of annotatielaag; scripts in de PDF worden niet uitgevoerd (geen scripting-laag).
 *
 * Niet in de unit-tests (jsdom heeft geen canvas); PdfViewer wordt met een mock getest.
 */

type Pdfjs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

let pdfjsPromise: Promise<Pdfjs> | null = null

/** pdf.js, één keer geladen (ook gebruikt door src/lib/documentText.ts). */
export function loadPdfjs(): Promise<Pdfjs> {
  pdfjsPromise ??= Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]).then(
    ([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default
      return pdfjs
    },
  )
  return pdfjsPromise
}

export interface RenderedPdf {
  pageCount: number
  destroy(): void
}

/**
 * Tekent alle pagina's onder elkaar in `container`, op de breedte van de container
 * en scherp op schermen met een hoge pixeldichtheid. Stopt als `isCancelled()` true wordt.
 */
export async function renderPdf(data: ArrayBuffer, container: HTMLElement, isCancelled: () => boolean): Promise<RenderedPdf> {
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ data: new Uint8Array(data) })
  const doc = await task.promise
  const destroy = () => void task.destroy()

  try {
    const width = Math.max(container.clientWidth, 280)
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 3)

    for (let number = 1; number <= doc.numPages; number++) {
      if (isCancelled()) break
      const page = await doc.getPage(number)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: (width / base.width) * pixelRatio })

      const canvas = document.createElement('canvas')
      canvas.className = 'pdf-page'
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.style.aspectRatio = `${viewport.width} / ${viewport.height}`
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', `Pagina ${number} van ${doc.numPages}`)
      container.appendChild(canvas)

      await page.render({ canvas, viewport }).promise
      page.cleanup()
    }
  } catch (error) {
    destroy()
    throw error
  }

  return { pageCount: doc.numPages, destroy }
}
