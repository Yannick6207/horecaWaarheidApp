import { Link } from 'react-router'
import { AuthLayout } from '../components/AuthLayout'

/** Na het verwijderen: de tokens zijn gewist, de server heeft alle sessies ingetrokken. */
export function AccountDeletedPage() {
  return (
    <AuthLayout title="Account verwijderd">
      <p className="alert alert-info" role="status">
        Je account en je gegevens zijn verwijderd. Je bent op al je apparaten uitgelogd.
      </p>
      <Link className="button button-primary button-block" to="/login" replace>
        Naar inloggen
      </Link>
    </AuthLayout>
  )
}
