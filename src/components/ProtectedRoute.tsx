import { Navigate, Outlet } from 'react-router'
import { useAuth } from '../auth/authContext'
import { FullPageSpinner } from './FullPageSpinner'
import { UnreachableScreen } from './UnreachableScreen'

/** Alleen met een sessie; anders naar /login. */
export function ProtectedRoute() {
  const { status } = useAuth()

  if (status === 'loading') return <FullPageSpinner label="Sessie herstellen…" />
  if (status === 'unreachable') return <UnreachableScreen />
  if (status !== 'authenticated') return <Navigate to="/login" replace />

  return <Outlet />
}
