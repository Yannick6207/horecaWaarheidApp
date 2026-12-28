import { useEffect, useState } from 'react'
import { posApi } from '../api/pos'

/**
 * Of er een kassa te koppelen is (GET /pos/providers geeft er minstens één).
 * Zolang er geen echte kassa is, staat de knop "Kassakoppeling" niet op
 * Financiële invoer, net zoals de functie op de website verborgen is. Op dev
 * en lokaal maakt HW_POS_ENABLE_TEST_PROVIDER de testkassa beschikbaar; dan
 * staat hij er wel.
 *
 * Eén verzoek per ingelogde gebruiker: elke keer dat Invoer opent, komt het
 * antwoord uit het geheugen.
 * Een mislukt verzoek telt als "niet beschikbaar" en wordt niet bewaard, zodat
 * het bij de volgende keer opnieuw geprobeerd wordt.
 */
let cached: { userId: number; promise: Promise<boolean> } | null = null

export function posAvailable(userId: number): Promise<boolean> {
  if (cached?.userId === userId) return cached.promise
  const promise = posApi.providers().then(
    (overview) => overview.providers.length > 0,
    () => {
      if (cached?.promise === promise) cached = null
      return false
    },
  )
  cached = { userId, promise }
  return promise
}

/** Alleen voor tests. */
export function resetPosAvailability(): void {
  cached = null
}

/** false tot het antwoord er is, zodat het item niet eerst verschijnt en dan verdwijnt. */
export function usePosAvailable(userId: number | null | undefined): boolean {
  const [result, setResult] = useState<{ userId: number; available: boolean } | null>(null)

  useEffect(() => {
    if (userId == null) return
    let active = true
    void posAvailable(userId).then((available) => {
      if (active) setResult({ userId, available })
    })
    return () => {
      active = false
    }
  }, [userId])

  return result !== null && result.userId === userId && result.available
}
