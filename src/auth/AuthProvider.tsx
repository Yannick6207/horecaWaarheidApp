import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import type { ApiUser, MeResponse } from '../api/types'
import * as session from './session'
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
  type LoginResult,
  type TwoFactorChallenge,
} from './authContext'

/**
 * De 2FA-uitdaging staat in sessionStorage, zodat een herlaad van /2fa niet
 * terug naar login hoeft. Het challenge token is 10 minuten geldig en zonder de
 * code uit de e-mail niets waard.
 */
const CHALLENGE_KEY = 'hw.2fa_challenge'

function loadChallenge(): TwoFactorChallenge | null {
  try {
    const raw = sessionStorage.getItem(CHALLENGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as TwoFactorChallenge
    if (!parsed.challengeToken || parsed.expiresAt <= Date.now()) {
      sessionStorage.removeItem(CHALLENGE_KEY)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function saveChallenge(challenge: TwoFactorChallenge | null): void {
  try {
    if (challenge) sessionStorage.setItem(CHALLENGE_KEY, JSON.stringify(challenge))
    else sessionStorage.removeItem(CHALLENGE_KEY)
  } catch {
    // sessionStorage niet beschikbaar: alleen in het geheugen.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUserState] = useState<ApiUser | MeResponse | null>(null)
  const [challenge, setChallengeState] = useState<TwoFactorChallenge | null>(loadChallenge)
  const bootstrapped = useRef(false)

  const setChallenge = useCallback((next: TwoFactorChallenge | null) => {
    saveChallenge(next)
    setChallengeState(next)
  }, [])

  const markLoggedOut = useCallback(() => {
    setUserState(null)
    setStatus('unauthenticated')
  }, [])

  // Eindigt de sessie (uitgelogd, refresh afgewezen, 401 na retry), dan zijn we
  // uitgelogd. ProtectedRoute stuurt de gebruiker vervolgens naar /login.
  // Context bevat alleen status + gebruiker, nooit tokens.
  useEffect(() => session.onSessionEnded(markLoggedOut), [markLoggedOut])

  // Opstarten: met het opgeslagen refresh token een nieuw access token ophalen, dan /me.
  useEffect(() => {
    if (bootstrapped.current) return
    bootstrapped.current = true

    void (async () => {
      try {
        if (!(await session.restoreSession())) {
          setStatus('unauthenticated')
          return
        }
        const me = await api.me()
        setUserState(me)
        setStatus('authenticated')
      } catch {
        // Geen verbinding of serverfout. Het refresh token blijft staan.
        setUserState(null)
        setStatus('unauthenticated')
      }
    })()
  }, [])

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const result = await session.login(email, password)

      if (result.status === 'two_factor_required') {
        setChallenge({
          challengeToken: result.challenge_token,
          expiresAt: Date.now() + result.expires_in * 1000,
          delivery: result.delivery,
        })
        return 'two_factor_required'
      }

      setChallenge(null)
      setUserState(result.user)
      setStatus('authenticated')
      return 'authenticated'
    },
    [setChallenge],
  )

  const verifyTwoFactor = useCallback(
    async (code: string): Promise<void> => {
      if (!challenge) throw new Error('Geen lopende 2FA-stap')
      // Bij een fout (ook verlopen/geblokkeerd) blijft de challenge staan; het
      // 2FA-scherm toont de melding en wist hem via cancelTwoFactor().
      const result = await session.verifyTwoFactor(challenge.challengeToken, code)
      setChallenge(null)
      setUserState(result.user)
      setStatus('authenticated')
    },
    [challenge, setChallenge],
  )

  const cancelTwoFactor = useCallback(() => setChallenge(null), [setChallenge])

  const logout = useCallback(async () => {
    await session.logout() // wist de tokens altijd, ook als de request faalt
    setChallenge(null)
    markLoggedOut()
  }, [markLoggedOut, setChallenge])

  const setUser = useCallback((next: MeResponse) => setUserState(next), [])

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, challenge, login, verifyTwoFactor, cancelTwoFactor, logout, setUser }),
    [status, user, challenge, login, verifyTwoFactor, cancelTwoFactor, logout, setUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
