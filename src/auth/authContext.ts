import { createContext, useContext } from 'react'
import type { ApiUser, MeResponse } from '../api/types'

/** loading = bij het opstarten wordt de sessie nog hersteld. */
export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'

/**
 * Lopende 2FA-stap, zonder het challenge token: dat staat alleen in het
 * geheugen van session.ts. Na een herlaadbeurt is de stap weg (-> /login).
 */
export interface TwoFactorChallenge {
  /** Unix-tijd in ms waarop de uitdaging verloopt. */
  expiresAt: number
  delivery: 'email'
}

export type LoginResult = 'authenticated' | 'two_factor_required'

export interface AuthContextValue {
  status: AuthStatus
  user: ApiUser | MeResponse | null
  /** Lopende 2FA-stap na een geslaagde wachtwoordcontrole. */
  challenge: TwoFactorChallenge | null
  login(email: string, password: string): Promise<LoginResult>
  verifyTwoFactor(code: string): Promise<void>
  /** Wist de 2FA-stap, bijvoorbeeld bij "terug naar inloggen". */
  cancelTwoFactor(): void
  logout(): Promise<void>
  /** Werkt de gebruiker bij met verse /me-data. */
  setUser(user: MeResponse): void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth moet binnen <AuthProvider> gebruikt worden')
  return value
}
