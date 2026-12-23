import { useCallback } from 'react'
import { useParams } from 'react-router'
import { contractsApi } from '../api/contracts'
import { PdfViewer } from '../components/PdfViewer'
import { BackLink } from '../components/BackLink'

/**
 * Het document zelf, als PDF in de app (pdf.js). Route /contracten/:id/document
 * voor een eigen contract (alleen de eigenaar), /contracten/voorbeelden/:key/document
 * voor een voorbeeld. Downloaden kan niet, net als op de website.
 */
export function ContractDocumentPage() {
  const { id, key } = useParams()
  const contractId = Number(id)
  const isExample = key !== undefined

  const load = useCallback(
    (signal: AbortSignal) => (isExample ? contractsApi.examplePreview(key, signal) : contractsApi.preview(contractId, signal)),
    [isExample, key, contractId],
  )

  const back = isExample ? `/contracten/voorbeelden/${key}` : `/contracten/${contractId}`

  return (
    <main className="content">
      <BackLink to={back}>
        {isExample ? 'Voorbeeld' : 'Contract'}
      </BackLink>

      <div className="page-header">
        <h1>Document</h1>
      </div>

      {!isExample && (!Number.isInteger(contractId) || contractId <= 0) ? (
        <section className="card">
          <h2>Contract niet gevonden</h2>
          <p className="muted">Dit contract bestaat niet (meer) of hoort niet bij je account.</p>
        </section>
      ) : (
        <PdfViewer load={load} label={isExample ? 'Voorbeeldcontract' : 'Contractdocument'} />
      )}
    </main>
  )
}
