import { useCallback, useEffect, useRef, useState } from 'react'
import { isApiError } from '../api/http'
import { posApi, type PosOauthRequest, type PosOauthStatus } from '../api/pos'
import { openExternal } from '../native/openExternal'

/**
 * Inloggen bij een kassa met auth "oauth":
 * 1. POST /pos/oauth/start geeft een sessie en start_url (een pagina van de
 *    eigen website die doorstuurt naar de kassa);
 * 2. de app opent start_url buiten de app (openExternal: nieuw tabblad,
 *    in-app-browser of standaardbrowser);
 * 3. de app vraagt elke poll_interval seconden GET /pos/oauth/status op tot de
 *    stand niet meer pending is, en meteen als de gebruiker terugkomt in de app.
 *
 * Stopt bij annuleren, als het scherm sluit en na het verlopen van de sessie
 * (10 minuten). Een verbroken verbinding tijdens het wachten is geen fout:
 * dan wordt het later opnieuw geprobeerd.
 */
export type PosOauthFlow =
  | { kind: 'idle' }
  | { kind: 'starting' }
  /** opened: false als de inlogpagina niet vanzelf openging (bijv. pop-upblokkering). */
  | { kind: 'waiting'; startUrl: string; opened: boolean }

export interface PosOauthHandlers {
  /** Klaar: connected, denied, failed of expired. */
  onDone: (status: PosOauthStatus) => void
  /** Starten mislukte, of de sessie bestaat niet meer (4xx). */
  onError: (err: unknown) => void
}

interface Run {
  cancelled: boolean
  controller: AbortController
  timer?: number
  poll?: () => void
}

/** Extra tijd na expires_at, zodat een terugkeer op het laatste moment nog meetelt. */
const GRACE_MS = 15_000
const FALLBACK_TTL_MS = 10 * 60_000

export function usePosOauth(handlers: PosOauthHandlers) {
  const [flow, setFlow] = useState<PosOauthFlow>({ kind: 'idle' })
  const run = useRef<Run | null>(null)
  const handlersRef = useRef(handlers)

  useEffect(() => {
    handlersRef.current = handlers
  })

  const stop = useCallback(() => {
    const current = run.current
    if (!current) return
    current.cancelled = true
    window.clearTimeout(current.timer)
    current.controller.abort()
    run.current = null
  }, [])

  useEffect(() => stop, [stop])

  // Terug in de app (ander tabblad, in-app-browser dicht): meteen kijken.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') run.current?.poll?.()
    }
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
    return () => {
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
    }
  }, [])

  const start = useCallback(
    async (request: PosOauthRequest) => {
      stop()
      const current: Run = { cancelled: false, controller: new AbortController() }
      run.current = current
      setFlow({ kind: 'starting' })

      let session
      try {
        session = await posApi.oauthStart(request, current.controller.signal)
      } catch (err) {
        if (current.cancelled) return
        run.current = null
        setFlow({ kind: 'idle' })
        handlersRef.current.onError(err)
        return
      }
      if (current.cancelled) return

      const opened = await openExternal(session.start_url).then(
        () => true,
        () => false,
      )
      if (current.cancelled) return
      setFlow({ kind: 'waiting', startUrl: session.start_url, opened })

      const sessionId = session.session_id
      const interval = Math.max(1, session.poll_interval) * 1000
      const expiresAt = session.expires_at ? Date.parse(session.expires_at) : NaN
      const deadline = (Number.isFinite(expiresAt) ? expiresAt : Date.now() + FALLBACK_TTL_MS) + GRACE_MS
      let inFlight = false

      const finish = (status: PosOauthStatus) => {
        current.cancelled = true
        window.clearTimeout(current.timer)
        if (run.current === current) run.current = null
        setFlow({ kind: 'idle' })
        handlersRef.current.onDone(status)
      }
      const expired = (): PosOauthStatus => ({ status: 'expired', error: null, connection: null, test: null, expires_at: session.expires_at })
      const schedule = () => {
        window.clearTimeout(current.timer)
        current.timer = window.setTimeout(poll, interval)
      }
      const poll = () => {
        if (current.cancelled || inFlight) return
        window.clearTimeout(current.timer)
        inFlight = true
        posApi
          .oauthStatus(sessionId, current.controller.signal)
          .then((status) => {
            if (current.cancelled) return
            if (status.status !== 'pending') finish(status)
            else if (Date.now() < deadline) schedule()
            else finish(expired())
          })
          .catch((err: unknown) => {
            if (current.cancelled) return
            if (isApiError(err) && err.status >= 400 && err.status < 500 && err.status !== 429) {
              stop()
              setFlow({ kind: 'idle' })
              handlersRef.current.onError(err)
            } else if (Date.now() < deadline) {
              schedule()
            } else {
              finish(expired())
            }
          })
          .finally(() => {
            inFlight = false
          })
      }

      current.poll = poll
      schedule()
    },
    [stop],
  )

  const cancel = useCallback(() => {
    stop()
    setFlow({ kind: 'idle' })
  }, [stop])

  /** De inlogpagina (opnieuw) openen, vanuit een klik van de gebruiker. */
  const reopen = useCallback(() => {
    if (flow.kind === 'waiting') void openExternal(flow.startUrl).catch(() => undefined)
  }, [flow])

  return { flow, start, cancel, reopen }
}
