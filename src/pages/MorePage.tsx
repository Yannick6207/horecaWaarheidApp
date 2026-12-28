import { Link } from 'react-router'
import { useAuth } from '../auth/authContext'
import { permissionsOf } from '../auth/permissions'
import { moreItemsFor } from '../components/navigation'
import { NavCount } from '../components/NavCount'
import { useCostsPendingCount } from '../lib/costsStore'

/**
 * "Meer" op de telefoon: de schermen die niet in de onderbalk passen. Vanaf
 * 900px staan ze in de zijbalk; daar is dit scherm niet nodig, maar het werkt wel.
 */
export function MorePage() {
  const { user } = useAuth()
  const items = moreItemsFor(permissionsOf(user))
  const costsPending = useCostsPendingCount(user?.id)

  return (
    <main className="content">
      <div className="page-header">
        <h1>Meer</h1>
      </div>
      <nav className="card more-list" aria-label="Meer">
        <ul>
          {items.map((item) => (
            <li key={item.to}>
              <Link to={item.to}>
                {item.icon}
                <span>
                  <strong>
                    {item.label}
                    {item.count === 'costs' && <NavCount count={costsPending} label="te bevestigen" />}
                  </strong>
                  <small>{item.description}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  )
}
