/**
 * Gedeeld tussen het scherm Kosten en de rest van de app:
 * - het aantal te bevestigen posten (pending_count) voor de badge in de navigatie;
 * - een signaal dat de financiële cijfers zijn veranderd, zodat dashboard,
 *   rapporten en invoer opnieuw laden (ook als ze op dat moment open staan).
 */
import { useEffect, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import { costsApi } from '../api/costs'

let pending: { userId: number; count: number } | null = null
let loading: { userId: number; promise: Promise<void> } | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

/** Nieuw aantal, bijv. uit GET /costs. */
export function setCostsPendingCount(userId: number, count: number): void {
  if (pending?.userId === userId && pending.count === count) return
  pending = { userId, count: Math.max(0, count) }
  emit()
}

/** Haalt het aantal op (één verzoek tegelijk per gebruiker). Een fout laat het oude aantal staan. */
export function refreshCostsPendingCount(userId: number): Promise<void> {
  if (loading?.userId === userId) return loading.promise
  const promise = costsApi
    .list({ status: 'pending' })
    .then((overview) => setCostsPendingCount(userId, overview.pending_count))
    .catch(() => undefined)
    .finally(() => {
      if (loading?.promise === promise) loading = null
    })
  loading = { userId, promise }
  return promise
}

/** Alleen voor tests. */
export function resetCostsStore(): void {
  pending = null
  loading = null
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Aantal te bevestigen posten van deze gebruiker; 0 zolang het niet bekend is. Haalt het één keer op. */
export function useCostsPendingCount(userId: number | null | undefined): number {
  const snapshot = useSyncExternalStore(subscribe, () => pending)

  useEffect(() => {
    if (userId == null || pending?.userId === userId) return
    void refreshCostsPendingCount(userId)
  }, [userId])

  return userId != null && snapshot?.userId === userId ? snapshot.count : 0
}

/* -------------------------------------------------------------------------
 * Financiële cijfers veranderd
 * ---------------------------------------------------------------------- */

const FINANCIAL_CHANGED = 'hw:financial-changed'

/** Na elke wijziging aan kostenposten: dashboard, rapporten en invoer laden opnieuw. */
export function notifyFinancialChanged(): void {
  window.dispatchEvent(new Event(FINANCIAL_CHANGED))
}

/**
 * Na een wijziging buiten het scherm Kosten (bijv. vaste kosten uit een
 * contract): het aantal te bevestigen posten opnieuw ophalen en dashboard,
 * rapporten, invoer, adviezen en Kosten laten herladen.
 */
export function costsChangedElsewhere(userId: number | null | undefined): void {
  if (userId != null) void refreshCostsPendingCount(userId)
  notifyFinancialChanged()
}

/** Voor een scherm met een reloadKey: laadt opnieuw na notifyFinancialChanged(). setReloadKey is stabiel. */
export function useReloadOnFinancialChange(setReloadKey: Dispatch<SetStateAction<number>>): void {
  useEffect(() => {
    const onChange = () => setReloadKey((key) => key + 1)
    window.addEventListener(FINANCIAL_CHANGED, onChange)
    return () => window.removeEventListener(FINANCIAL_CHANGED, onChange)
  }, [setReloadKey])
}
