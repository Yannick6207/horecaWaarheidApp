import { useCallback, useState, type FormEvent } from 'react'
import { contractCostsApi } from '../api/contractCosts'
import type { ContractSummary } from '../api/contracts'
import { END_DATE_HINT } from '../lib/contractCosts'
import { FieldError } from './FieldError'
import { mapContractFields, useContractWrite, type WriteNotice } from './useContractWrite'

const FIELDS = ['end_date', 'supplier'] as const

/**
 * Contracteinddatum en leverancier (POST /contracts/{id}/details). Volgt de
 * gewone contractrechten, dus ook zonder can_write van de kosten.
 */
export function ContractDetailsCard({ contract, onSaved, onUncertain }: { contract: ContractSummary; onSaved: (contract: ContractSummary) => void; onUncertain: () => void }) {
  const [editing, setEditing] = useState(false)
  const [endDate, setEndDate] = useState(contract.end_date ?? '')
  const [supplier, setSupplier] = useState(contract.supplier ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<WriteNotice | null>(null)
  const uncertain = useCallback(() => {
    setEditing(false)
    onUncertain()
  }, [onUncertain])
  const { write, busy } = useContractWrite({ setNotice, onUncertain: uncertain })

  const open = () => {
    setEndDate(contract.end_date ?? '')
    setSupplier(contract.supplier ?? '')
    setErrors({})
    setNotice(null)
    setEditing(true)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setErrors({})
    const result = await write('details', (signal) => contractCostsApi.details(contract.id, { end_date: endDate, supplier }, signal), 'Opslaan is mislukt. Probeer het opnieuw.')
    if (result.kind === 'fields') setErrors(mapContractFields(result.fields, FIELDS))
    if (result.kind === 'ok') {
      setEditing(false)
      setNotice({ tone: 'success', text: 'De contractgegevens zijn opgeslagen.' })
      onSaved(result.value)
    }
  }

  return (
    <section className="card" aria-labelledby="contract-details-title">
      <h2 id="contract-details-title">Contractgegevens</h2>
      {notice && (
        <div className={`alert alert-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          <p>{notice.text}</p>
        </div>
      )}
      {!editing ? (
        <>
          <dl className="details">
            <div>
              <dt>Leverancier</dt>
              <dd>{contract.supplier || '–'}</dd>
            </div>
          </dl>
          <p className="field-hint">{END_DATE_HINT}</p>
          <div className="button-row">
            <button className="button button-secondary" type="button" onClick={open}>
              Einddatum of leverancier wijzigen
            </button>
          </div>
        </>
      ) : (
        <form className="form" onSubmit={(e) => void submit(e)} noValidate aria-label="Contractgegevens wijzigen">
          <div className="form-grid">
            <label className="field">
              <span>Contracteinddatum (optioneel)</span>
              <input type="date" name="end_date" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-invalid={errors.end_date ? true : undefined} />
              <small className="field-hint">{END_DATE_HINT}</small>
              <FieldError message={errors.end_date} />
            </label>
            <label className="field">
              <span>Leverancier</span>
              <input type="text" name="supplier" maxLength={190} autoComplete="off" value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-invalid={errors.supplier ? true : undefined} />
              <FieldError message={errors.supplier} />
            </label>
          </div>
          {errors.form && <FieldError message={errors.form} />}
          <div className="button-row">
            <button className="button button-primary" type="submit" disabled={busy !== null}>
              {busy ? 'Opslaan…' : 'Opslaan'}
            </button>
            <button className="button button-secondary" type="button" disabled={busy !== null} onClick={() => setEditing(false)}>
              Annuleren
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
