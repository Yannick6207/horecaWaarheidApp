import { useState } from 'react'
import { useAuth } from '../auth/authContext'
import { AuthLayout } from './AuthLayout'

/** Er is een sessie, maar de server was bij het opstarten niet bereikbaar. */
export function UnreachableScreen() {
  const { startupError, retryRestore, logout } = useAuth()
  const [loggingOut, setLoggingOut] = useState(false)

  async function handleLogout() {
    setLoggingOut(true)
    await logout()
  }

  return (
    <AuthLayout title="Geen verbinding" subtitle="Je bent nog ingelogd, maar de server is nu niet bereikbaar.">
      <p className="alert alert-error" role="alert">
        {startupError}
      </p>
      <button className="button button-primary" type="button" onClick={retryRestore}>
        Opnieuw proberen
      </button>
      <button className="button button-link" type="button" onClick={handleLogout} disabled={loggingOut}>
        Uitloggen
      </button>
    </AuthLayout>
  )
}
