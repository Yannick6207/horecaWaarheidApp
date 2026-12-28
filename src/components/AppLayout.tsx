import { useCallback, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../auth/authContext'
import logo from '../assets/logo.png'
import { permissionsOf } from '../auth/permissions'
import { useCostsPendingCount } from '../lib/costsStore'
import { isMorePath, MORE_PATH, navItemsFor, type NavItem } from './navigation'
import { NavCount } from './NavCount'

const itemClass = (item: NavItem) => (item.wideOnly ? 'nav-item-wide' : item.narrowOnly ? 'nav-item-narrow' : undefined)

/**
 * Schil rond de ingelogde schermen.
 * - Telefoon: bovenbalk met logo en uitloggen, navigatie onderin. Wat daar
 *   niet past (adviezen, rapporten, profiel, instellingen) staat onder "Meer".
 * - Breder dan 900px (Tauri, tablet, browser): zijbalk links met alle schermen.
 * Welke variant zichtbaar is, regelt de CSS; er is één navigatie in de DOM.
 */
/** Of een item ook actief is door activeFor (NavLink kent alleen de eigen route). */
function isAlsoActive(item: NavItem, pathname: string): boolean {
  return (item.activeFor ?? []).some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

export function AppLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [loggingOut, setLoggingOut] = useState(false)

  const handleLogout = useCallback(async () => {
    setLoggingOut(true)
    await logout()
    navigate('/login', { replace: true })
  }, [logout, navigate])

  const name = user?.display_name
  // Op de telefoon staat "Meer" ook aan bij de schermen die eronder vallen.
  const moreActive = isMorePath(pathname)
  const navItems = navItemsFor(permissionsOf(user))
  const costsPending = useCostsPendingCount(user?.id)

  return (
    <div className="layout">
      <header className="topbar layout-topbar">
        <div className="topbar-brand">
          <img className="brand-logo" src={logo} alt="Horecawaarheid" width={333} height={258} />
          {name && <p className="topbar-user">{name}</p>}
        </div>
        <button className="button button-secondary button-small" type="button" onClick={handleLogout} disabled={loggingOut}>
          {loggingOut ? 'Uitloggen…' : 'Uitloggen'}
        </button>
      </header>

      <nav className="layout-nav" aria-label="Hoofdmenu">
        <img className="brand-logo layout-nav-logo" src={logo} alt="Horecawaarheid" width={333} height={258} />
        <ul>
          {navItems.map((item) => {
            const content = (
              <>
                {item.icon}
                <span>{item.label}</span>
                {item.count === 'costs' && <NavCount count={costsPending} label="te bevestigen" />}
              </>
            )
            return (
              <li key={item.to} className={itemClass(item)}>
                {item.to === MORE_PATH ? (
                  // NavLink kent alleen de eigen route; "Meer" staat ook aan op de schermen eronder.
                  <Link to={item.to} className={`nav-link${moreActive ? ' active' : ''}`} aria-current={moreActive ? 'page' : undefined}>
                    {content}
                  </Link>
                ) : (
                  <NavLink to={item.to} className={({ isActive }) => `nav-link${isActive || isAlsoActive(item, pathname) ? ' active' : ''}`}>
                    {content}
                  </NavLink>
                )}
              </li>
            )
          })}
        </ul>
        <div className="layout-nav-footer">
          {name && <p className="topbar-user">{name}</p>}
          <button className="button button-secondary button-small" type="button" onClick={handleLogout} disabled={loggingOut}>
            {loggingOut ? 'Uitloggen…' : 'Uitloggen'}
          </button>
        </div>
      </nav>

      <div className="layout-main">
        <Outlet />
      </div>
    </div>
  )
}
