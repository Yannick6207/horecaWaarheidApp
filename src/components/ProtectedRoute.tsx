import { Navigate, Outlet } from 'react-router'
import { useAuth } from '../auth/authContext'
import { FullPageSpinner } from './FullPageSpinner'

/** Alleen met een sessie; anders naar /login. */
export function ProtectedRoute() {
  const { status } = useAuth()

  if (status === 'loading') return <FullPageSpinner label="Sessie herstellen…" />
  if (status !== 'authenticated') return <Navigate to="/login" replace />

  return <Outlet />
}
