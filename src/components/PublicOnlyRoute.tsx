import { Navigate, Outlet } from 'react-router'
import { useAuth } from '../auth/authContext'
import { FullPageSpinner } from './FullPageSpinner'

/** Login en 2FA: wie al ingelogd is, gaat door naar het dashboard. */
export function PublicOnlyRoute() {
  const { status } = useAuth()

  if (status === 'loading') return <FullPageSpinner label="Sessie herstellen…" />
  if (status === 'authenticated') return <Navigate to="/dashboard" replace />

  return <Outlet />
}
