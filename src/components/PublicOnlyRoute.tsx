import { Navigate, Outlet } from 'react-router'
import { useAuth } from '../auth/authContext'
import { FullPageSpinner } from './FullPageSpinner'
import { UnreachableScreen } from './UnreachableScreen'

/** Login en 2FA: wie al ingelogd is, gaat door naar het dashboard. */
export function PublicOnlyRoute() {
  const { status } = useAuth()

  if (status === 'loading') return <FullPageSpinner label="Sessie herstellen…" />
  if (status === 'unreachable') return <UnreachableScreen />
  if (status === 'authenticated') return <Navigate to="/dashboard" replace />

  return <Outlet />
}
