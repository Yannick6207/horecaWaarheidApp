import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { isApiError, isSessionRejected } from '../api/http'
import type { ApiUser, MeResponse } from '../api/types'
import * as session from './session'
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
  type LoginResult,
  type TwoFactorChallenge,
} from './authContext'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUserState] = useState<ApiUser | MeResponse | null>(null)
  // Alleen of er een 2FA-stap loopt en tot wanneer. Het challenge token zelf staat
  // in het geheugen van session.ts. Na een herlaadbeurt is dit null -> /login.
  const [challenge, setChallenge] = useState<TwoFactorChallenge | null>(null)
  const [startupError, setStartupError] = useState<string | null>(null)
  const bootstrapped = useRef(false)

  const markLoggedOut = useCallback(() => {
    setChallenge(null)
    setUserState(null)
    setStatus('unauthenticated')
  }, [])

  // Eindigt de sessie (uitgelogd, refresh afgewezen, 401 na retry), dan zijn we
  // uitgelogd. ProtectedRoute stuurt de gebruiker vervolgens naar /login.
  // Context bevat alleen status + gebruiker, nooit tokens.
  useEffect(() => session.onSessionEnded(markLoggedOut), [markLoggedOut])

  // Opstarten: met het opgeslagen refresh token een nieuw access token ophalen, dan /me.
  const restore = useCallback(async () => {
    setStatus('loading')
    setStartupError(null)
    try {
      if (!(await session.restoreSession())) {
        setStatus('unauthenticated')
        return
      }
      const me = await api.me()
      setUserState(me)
      setStatus('authenticated')
    } catch (error) {
      setUserState(null)
      if (isSessionRejected(error)) {
        // Sessie afgewezen: tokens zijn al gewist -> loginscherm.
        setStatus('unauthenticated')
        return
      }
      // Geen verbinding, 429 of serverfout. Het refresh token blijft staan.
      setStartupError(
        isApiError(error) ? error.message : 'De server is niet bereikbaar. Probeer het later opnieuw.',
      )
      setStatus('unreachable')
    }
  }, [])

  useEffect(() => {
    if (bootstrapped.current) return
    bootstrapped.current = true
    void restore()
  }, [restore])

  const retryRestore = useCallback(() => void restore(), [restore])

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const result = await session.login(email, password)

      if (result.status === 'two_factor_required') {
        setChallenge({ expiresAt: result.expiresAt, delivery: result.delivery })
        return 'two_factor_required'
      }

      setChallenge(null)
      setUserState(result.user)
      setStatus('authenticated')
      return 'authenticated'
    },
    [],
  )

  const verifyTwoFactor = useCallback(
    async (code: string): Promise<void> => {
      // Bij een fout (ook verlopen/geblokkeerd) blijft `challenge` staan, zodat het
      // 2FA-scherm de melding kan tonen; "opnieuw inloggen" roept cancelTwoFactor().
      const result = await session.verifyTwoFactor(code)
      setChallenge(null)
      setUserState(result.user)
      setStatus('authenticated')
    },
    [],
  )

  const cancelTwoFactor = useCallback(() => {
    session.cancelTwoFactor()
    setChallenge(null)
  }, [])

  const logout = useCallback(async () => {
    await session.logout() // wist de tokens altijd, ook als de request faalt
    markLoggedOut()
  }, [markLoggedOut])

  const setUser = useCallback((next: MeResponse) => setUserState(next), [])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      challenge,
      login,
      verifyTwoFactor,
      cancelTwoFactor,
      logout,
      startupError,
      retryRestore,
      setUser,
    }),
    [status, user, challenge, login, verifyTwoFactor, cancelTwoFactor, logout, startupError, retryRestore, setUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
