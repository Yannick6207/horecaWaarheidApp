/**
 * Bevestigen van kostenposten, los en in een groep. De vragen aan de
 * gebruiker (dubbele post, handmatig weekbedrag) gaan via callbacks, zodat
 * het scherm de dialogen toont en de volgorde hier te testen is.
 *
 * Herkenning altijd op code, nooit alleen op status 409.
 */
import {
  bulkDuplicateMatches,
  bulkManualLeading,
  costsApi,
  costsDuplicate,
  costsManualLeading,
  MAX_BULK_CONFIRM,
  resolutionKey,
  type ConfirmOptions,
  type CostCategory,
  type CostDuplicateMatch,
  type CostManualLeading,
  type CostResolve,
  type CostSaved,
  type CostWeek,
} from '../api/costs'
import { isApiError } from '../api/http'

type Api = Pick<typeof costsApi, 'confirm' | 'confirmMany'>

/** Codes waarna de lijst verouderd is: melding tonen en verversen. */
export const STALE_CODES = ['hw_costs_invalid_state', 'hw_costs_not_found'] as const

export interface SingleConfirmAsk {
  /** true = "Toch bevestigen", false = annuleren. */
  duplicate(matches: CostDuplicateMatch[]): Promise<boolean>
  /** add of replace, of null = annuleren. */
  manual(info: CostManualLeading): Promise<CostResolve | null>
}

export type SingleConfirmOutcome =
  | { kind: 'confirmed'; saved: CostSaved }
  | { kind: 'cancelled' }
  /** Week wordt net bijgewerkt: opnieuw proberen met dezelfde keuzes (options). */
  | { kind: 'busy'; options: ConfirmOptions; message: string }
  /** hw_costs_invalid_state of hw_costs_not_found: melding tonen en de lijst verversen. */
  | { kind: 'stale'; code: string; message: string }
  | { kind: 'error'; error: unknown }

/** Hooguit zoveel verzoeken: dubbel, handmatig, en de laatste poging met beide. */
const SINGLE_ATTEMPTS = 3

/**
 * Bevestigt één post. Eerst zonder keuzes; bij hw_costs_possible_duplicate
 * vraagt hij of het toch mag (allow_duplicate=1), bij hw_costs_manual_leading
 * of het bedrag erbij of in plaats van het handmatige bedrag komt (resolve).
 * Komen beide na elkaar, dan gaan bij de laatste poging allebei mee.
 * `initial` is voor opnieuw proberen na hw_costs_busy.
 */
export async function confirmCost(id: number, ask: SingleConfirmAsk, initial: ConfirmOptions = {}, api: Api = costsApi): Promise<SingleConfirmOutcome> {
  let options: ConfirmOptions = { ...initial }

  for (let attempt = 0; attempt < SINGLE_ATTEMPTS + 1; attempt++) {
    try {
      return { kind: 'confirmed', saved: await api.confirm(id, options) }
    } catch (error) {
      const matches = costsDuplicate(error)
      if (matches && !options.allowDuplicate) {
        if (!(await ask.duplicate(matches))) return { kind: 'cancelled' }
        options = { ...options, allowDuplicate: true }
        continue
      }

      const manual = costsManualLeading(error)
      if (manual && !options.resolve) {
        const choice = await ask.manual(manual)
        if (!choice) return { kind: 'cancelled' }
        options = { ...options, resolve: choice }
        continue
      }

      if (isApiError(error) && error.code === 'hw_costs_busy') return { kind: 'busy', options, message: error.message }
      if (isApiError(error) && (STALE_CODES as readonly string[]).includes(error.code)) return { kind: 'stale', code: error.code, message: error.message }
      return { kind: 'error', error }
    }
  }

  return { kind: 'error', error: new Error('Bevestigen lukte niet na meerdere pogingen.') }
}

/* -------------------------------------------------------------------------
 * Groepsbevestiging
 * ---------------------------------------------------------------------- */

export interface BulkGroup {
  /** "2026-W53|huurkosten" */
  key: string
  week_key: string
  category: CostCategory | ''
  /** Bedragen uit het nieuwste antwoord. */
  info: CostManualLeading
  ids: number[]
}

export interface BulkAsk {
  /** Per dubbele post: true = toch bevestigen, false = overslaan. */
  duplicate(id: number, matches: CostDuplicateMatch[]): Promise<boolean>
  /** Eén keer per week en kostensoort: add, replace, of null = deze posten overslaan. */
  resolution(group: BulkGroup): Promise<CostResolve | null>
}

export interface BulkFailure {
  id: number
  code: string
  message: string
}

export interface BulkSummary {
  confirmed: number[]
  skipped: number[]
  failed: BulkFailure[]
  /** De nieuwste weekgegevens per week. */
  weeks: CostWeek[]
}

/** Ronde 1, na de dubbele posten opnieuw, na de keuzes per week opnieuw; ruimte voor één verandering tussendoor. */
const BULK_ROUNDS = 5

/**
 * Bevestigt een groep posten (per verzoek maximaal 100):
 * 1. Alles versturen. Bevestigd, fout en bezet zijn klaar.
 * 2. Dubbele posten eerst: per post toch bevestigen of overslaan. De nog
 *    open posten opnieuw versturen met allow_duplicate_ids, zodat de
 *    bedragen bij een handmatig weekbedrag kloppen.
 * 3. Daarna per week en kostensoort één keer add of replace, met de bedragen
 *    uit het nieuwste antwoord, en opnieuw versturen met resolutions.
 */
export async function confirmCostsInBulk(ids: number[], ask: BulkAsk, api: Api = costsApi): Promise<BulkSummary> {
  const confirmed: number[] = []
  const skipped: number[] = []
  const failed: BulkFailure[] = []
  const weeks = new Map<string, CostWeek>()
  const allow = new Set<number>()
  const resolutions: Record<string, CostResolve> = {}
  let open = Array.from(new Set(ids))

  const done = (id: number) => {
    open = open.filter((other) => other !== id)
  }
  const fail = (id: number, code: string, message: string) => {
    failed.push({ id, code, message })
    done(id)
  }

  const keyOf = (result: Parameters<typeof bulkManualLeading>[0]) => {
    const info = bulkManualLeading(result)
    return info ? resolutionKey(info.week_key, info.category) : ''
  }

  for (let round = 0; round < BULK_ROUNDS && open.length > 0; round++) {
    const duplicates: Array<{ id: number; matches: CostDuplicateMatch[] }> = []
    const groups = new Map<string, BulkGroup>()

    const batch = [...open]
    for (let start = 0; start < batch.length; start += MAX_BULK_CONFIRM) {
      const chunk = batch.slice(start, start + MAX_BULK_CONFIRM)
      let response
      try {
        response = await api.confirmMany({ ids: chunk, allowDuplicateIds: chunk.filter((id) => allow.has(id)), resolutions: { ...resolutions } })
      } catch (error) {
        // Het verzoek zelf mislukte: niet automatisch herhalen.
        const code = isApiError(error) ? error.code : 'network_error'
        const message = isApiError(error) ? error.message : 'Bevestigen is mislukt.'
        chunk.forEach((id) => fail(id, code, message))
        continue
      }

      response.weeks.forEach((week) => weeks.set(week.week_key, week))
      const seen = new Set<number>()
      for (const result of response.results) {
        if (!chunk.includes(result.id) || seen.has(result.id)) continue
        seen.add(result.id)
        if (result.result === 'confirmed') {
          confirmed.push(result.id)
          done(result.id)
        } else if (result.result === 'duplicate' && !allow.has(result.id)) {
          duplicates.push({ id: result.id, matches: bulkDuplicateMatches(result) })
        } else if (result.result === 'conflict' && bulkManualLeading(result) && !(keyOf(result) in resolutions)) {
          const info = bulkManualLeading(result)!
          const key = keyOf(result)
          const group = groups.get(key) ?? { key, week_key: info.week_key, category: info.category, info, ids: [] }
          group.ids.push(result.id)
          groups.set(key, group)
        } else {
          fail(result.id, result.error?.code ?? result.result, result.error?.message ?? 'Bevestigen is mislukt.')
        }
      }
      // Wat de server niet terugstuurde, telt als mislukt.
      chunk.filter((id) => !seen.has(id)).forEach((id) => fail(id, 'missing', 'Geen antwoord voor deze post.'))
    }

    if (duplicates.length > 0) {
      for (const { id, matches } of duplicates) {
        if (await ask.duplicate(id, matches)) {
          allow.add(id)
        } else {
          skipped.push(id)
          done(id)
        }
      }
      // Conflicten pas vragen na een nieuw antwoord: de toegestane dubbele posten tellen dan mee.
      continue
    }

    if (groups.size > 0) {
      for (const group of groups.values()) {
        const choice = await ask.resolution(group)
        if (choice) {
          resolutions[group.key] = choice
        } else {
          group.ids.forEach((id) => {
            skipped.push(id)
            done(id)
          })
        }
      }
      continue
    }
  }

  open.forEach((id) => failed.push({ id, code: 'unfinished', message: 'Deze post kon niet worden afgerond. Probeer het opnieuw.' }))

  return { confirmed, skipped, failed, weeks: Array.from(weeks.values()) }
}
