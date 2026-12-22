import { Link } from 'react-router'
import { MORE_ITEMS } from '../components/navigation'

/**
 * "Meer" op de telefoon: de schermen die niet in de onderbalk passen. Vanaf
 * 900px staan ze in de zijbalk; daar is dit scherm niet nodig, maar het werkt wel.
 */
export function MorePage() {
  return (
    <main className="content">
      <div className="page-header">
        <h1>Meer</h1>
      </div>
      <nav className="card more-list" aria-label="Meer">
        <ul>
          {MORE_ITEMS.map((item) => (
            <li key={item.to}>
              <Link to={item.to}>
                {item.icon}
                <span>
                  <strong>{item.label}</strong>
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
