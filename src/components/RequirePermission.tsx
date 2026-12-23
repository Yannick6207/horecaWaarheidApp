import type { ReactNode } from 'react'
import { Navigate, Outlet } from 'react-router'
import type { UserPermissions } from '../api/types'
import { useAuth } from '../auth/authContext'
import { permissionsOf } from '../auth/permissions'

/**
 * Alleen met dit recht uit /me (permissions); anders naar het dashboard.
 * Alleen voor de navigatie: de server weigert zelf ook met 403.
 */
export function RequirePermission({ permission }: { permission: keyof UserPermissions }) {
  const { user } = useAuth()
  if (!permissionsOf(user)[permission]) return <Navigate to="/dashboard" replace />
  return <Outlet />
}

/**
 * De assistent is er voor klanten. Beheerders en medewerkers krijgen op die plek
 * het supportpaneel, net als de chatknop op de website.
 */
export function ChatOrSupport({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (permissionsOf(user).support) return <Navigate to="/support" replace />
  return <>{children}</>
}
