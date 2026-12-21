import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { CONTRACT_ACCEPT, CONTRACT_TYPES, contractFileError, contractsApi } from '../api/contracts'
import { isApiError } from '../api/http'
import { FieldError } from '../components/FieldError'
import { sitePage } from '../config'
import { openExternal } from '../native/openExternal'

/** Bij deze fouten helpt een groter abonnement. */
const LIMIT_CODES = ['hw_contract_storage_limit', 'hw_contract_analysis_limit']

type Notice = { text: string; upgrade: boolean }

/**
 * Contract uploaden (POST /contracts). De server plant de analyse in; daarna
 * gaat de app naar het detailscherm, dat de status pollt tot de analyse klaar is.
 */
export function ContractUploadPage() {
  const navigate = useNavigate()
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<string>(CONTRACT_TYPES[0])
  const [fileError, setFileError] = useState<string | undefined>()
  const [notice, setNotice] = useState<Notice | null>(null)
  const [uploading, setUploading] = useState(false)

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0] ?? null
    setFile(chosen)
    setNotice(null)
    setFileError(chosen ? (contractFileError(chosen) ?? undefined) : undefined)
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (uploading) return
    const error = contractFileError(file)
    if (error || !file) {
      setFileError(error ?? undefined)
      return
    }

    setUploading(true)
    setNotice(null)
    setFileError(undefined)
    try {
      const result = await contractsApi.uploadWithRecovery({ file, name, type })
      navigate(`/contracten/${result.contract_id}`, { replace: true })
    } catch (err) {
      setUploading(false)
      if (isApiError(err) && err.status === 401) return // AuthContext stuurt naar /login
      if (isApiError(err) && err.fields?.contract_bestand) {
        setFileError(err.fields.contract_bestand)
        return
      }
      setNotice({
        text: isApiError(err) ? err.message : 'Uploaden is mislukt. Probeer het opnieuw.',
        upgrade: isApiError(err) && LIMIT_CODES.includes(err.code),
      })
    }
  }

  return (
    <main className="content">
      <Link className="back-link" to="/contracten">
        ← Contracten
      </Link>

      <div className="page-header">
        <h1>Contract uploaden</h1>
      </div>

      <section className="card">
        <form className="form" onSubmit={(e) => void onSubmit(e)} noValidate>
          <label className="field">
            Bestand
            <input
              type="file"
              accept={CONTRACT_ACCEPT}
              onChange={onFileChange}
              disabled={uploading}
              aria-invalid={fileError ? 'true' : undefined}
            />
            <FieldError message={fileError} />
          </label>
          <p className="field-hint">
            PDF, DOCX of TXT, maximaal 10 MB. Een scan of foto zonder tekst kan niet worden geanalyseerd: gebruik een PDF waarin je de tekst kunt
            selecteren.
          </p>

          <label className="field">
            Contractnaam (optioneel)
            <input
              type="text"
              value={name}
              placeholder="Bijv. huurcontract pand"
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              disabled={uploading}
            />
          </label>

          <label className="field">
            Contracttype
            <select value={type} onChange={(e) => setType(e.target.value)} disabled={uploading}>
              {CONTRACT_TYPES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          {notice && (
            <div className="alert alert-error" role="alert">
              <p>{notice.text}</p>
              {notice.upgrade && (
                <button className="button button-link" type="button" onClick={() => void openExternal(sitePage('abonnementen'))}>
                  Bekijk abonnementen op de website
                </button>
              )}
            </div>
          )}

          <button className="button button-primary" type="submit" disabled={uploading}>
            {uploading ? 'Bezig met uploaden…' : 'Contract uploaden'}
          </button>
        </form>
      </section>
    </main>
  )
}
