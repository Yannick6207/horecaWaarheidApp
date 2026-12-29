import { useEffect, useRef, useState } from 'react'
import { contractCostsAfterEnd, type AfterEnd, type ContractCosts } from '../api/contractCosts'
import { isApiError } from '../api/http'
import { DRY_RUN_DELAY_MS } from '../lib/contractCosts'
import { purchaseErrorText } from '../native/purchaseLinks'

export type DryRunState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ok'; data: ContractCosts }
  /** 400 met data.fields (sleutels van de API), 409 after_end of een andere fout: bij het veld tonen, geen dialoog. */
  | { kind: 'error'; fields: Record<string, string>; afterEnd: AfterEnd | null; message: string }

/**
 * Voorbeeld van de server (dry_run=1) voor de invoer in `key`. Wacht kort na
 * het typen; een nieuwer verzoek breekt het oude af, en een antwoord dat
 * toch later binnenkomt dan een nieuwer verzoek wordt genegeerd. key null =
 * invoer nog niet compleet, geen verzoek.
 */
export function useDryRun(key: string | null, run: (signal: AbortSignal) => Promise<ContractCosts>): DryRunState {
  const [state, setState] = useState<DryRunState>({ kind: 'idle' })
  const runRef = useRef(run)
  const seq = useRef(0)

  useEffect(() => {
    runRef.current = run
  })

  useEffect(() => {
    const current = ++seq.current
    if (key === null) {
      setState({ kind: 'idle' })
      return
    }
    setState({ kind: 'loading' })
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      runRef
        .current(controller.signal)
        .then((data) => {
          if (current === seq.current) setState({ kind: 'ok', data })
        })
        .catch((error: unknown) => {
          if (current !== seq.current || controller.signal.aborted) return
          if (isApiError(error) && error.status === 401) return
          setState({
            kind: 'error',
            fields: isApiError(error) ? (error.fields ?? {}) : {},
            afterEnd: contractCostsAfterEnd(error),
            message: isApiError(error) ? purchaseErrorText(error.code, error.message) : 'Het weekbedrag kon niet worden berekend.',
          })
        })
    }, DRY_RUN_DELAY_MS)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [key])

  return state
}
