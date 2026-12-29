import { useCallback, useEffect, useRef, useState } from 'react'
import { contractCostsAfterEnd, type AfterEnd, type AfterEndChoice } from '../api/contractCosts'
import { isApiError } from '../api/http'
import { CONTRACT_COSTS_TIMEOUT_MS } from '../lib/contractCosts'
import { purchaseErrorText } from '../native/purchaseLinks'

export type WriteResult<T> =
  | { kind: 'ok'; value: T }
  /** Veldfouten van de server (data.fields), met de sleutels van de API. */
  | { kind: 'fields'; fields: Record<string, string> }
  /** Melding is al gezet, of de gebruiker heeft geannuleerd, of het antwoord is onbekend. */
  | { kind: 'done' }

export interface WriteNotice {
  tone: 'success' | 'error' | 'warning' | 'info'
  text: string
  upgrade?: boolean
  link?: { to: string; label: string }
}

/** Kan het verzoek de server bereikt hebben zonder dat we het antwoord kregen? */
export function outcomeUnknown(error: unknown, timedOut: boolean): boolean {
  if (timedOut) return true
  return isApiError(error) && (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504)
}

export const UNCERTAIN_TEXT = 'Er kwam geen antwoord van de server. De gegevens zijn ververst: controleer of je wijziging is opgeslagen voordat je het opnieuw probeert.'

/**
 * Eén schrijfactie tegelijk (ook twee klikken in hetzelfde moment), met een
 * time-out. Geen antwoord: verversen in plaats van opnieuw versturen. Bij
 * 409 hw_contract_costs_after_end vraagt askAfterEnd wat er moet gebeuren en
 * gaat hetzelfde verzoek met die keuze opnieuw.
 */
export function useContractWrite({
  setNotice,
  onUncertain,
  askAfterEnd,
}: {
  setNotice: (notice: WriteNotice | null) => void
  onUncertain: () => void
  askAfterEnd?: (info: AfterEnd) => Promise<AfterEndChoice | null>
}) {
  const busyRef = useRef(false)
  const mounted = useRef(true)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const write = useCallback(
    async <T>(name: string, run: (signal: AbortSignal, choice?: AfterEndChoice) => Promise<T>, fallback: string): Promise<WriteResult<T>> => {
      if (busyRef.current) return { kind: 'done' }
      busyRef.current = true
      setBusy(name)
      setNotice(null)
      let choice: AfterEndChoice | undefined
      try {
        for (;;) {
          const controller = new AbortController()
          let timedOut = false
          const timer = window.setTimeout(() => {
            timedOut = true
            controller.abort()
          }, CONTRACT_COSTS_TIMEOUT_MS)
          try {
            return { kind: 'ok', value: await run(controller.signal, choice) }
          } catch (error) {
            const afterEnd = contractCostsAfterEnd(error)
            if (afterEnd && !choice && askAfterEnd) {
              const picked = await askAfterEnd(afterEnd)
              if (!picked || !mounted.current) return { kind: 'done' }
              choice = picked
              continue
            }
            if (isApiError(error) && error.status === 401) return { kind: 'done' }
            if (outcomeUnknown(error, timedOut)) {
              // Nooit automatisch opnieuw: de wijziging kan al zijn opgeslagen.
              setNotice({ tone: 'warning', text: UNCERTAIN_TEXT })
              onUncertain()
              return { kind: 'done' }
            }
            if (isApiError(error)) {
              if (error.fields && Object.keys(error.fields).length > 0) return { kind: 'fields', fields: error.fields }
              const upgrade = error.code === 'hw_contract_costs_feature_required'
              setNotice({ tone: 'error', text: purchaseErrorText(error.code, error.message), upgrade })
              // Rechten of contracttype veranderd: de gegevens opnieuw laden.
              if (upgrade || error.code === 'hw_contract_costs_type_not_supported' || error.status === 404) onUncertain()
              return { kind: 'done' }
            }
            setNotice({ tone: 'error', text: fallback })
            return { kind: 'done' }
          } finally {
            window.clearTimeout(timer)
          }
        }
      } finally {
        busyRef.current = false
        if (mounted.current) setBusy(null)
      }
    },
    [setNotice, onUncertain, askAfterEnd],
  )

  return { write, busy }
}

/** Velden van de API bij het juiste formulierveld; onbekende velden onder "form". */
export function mapContractFields(fields: Record<string, string>, known: readonly string[]): Record<string, string> {
  const alias: Record<string, string> = { net_cents: 'net', vat_cents: 'vat' }
  const result: Record<string, string> = {}
  for (const [key, message] of Object.entries(fields)) {
    const field = alias[key] ?? key
    const target = known.includes(field) ? field : 'form'
    result[target] = result[target] ? `${result[target]} ${message}` : message
  }
  return result
}
