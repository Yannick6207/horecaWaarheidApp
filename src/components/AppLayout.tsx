import { useCallback, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { useAuth } from '../auth/authContext'
import logo from '../assets/logo.png'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  /** Alleen in de zijbalk (vanaf 900px); op de telefoon via het dashboard. */
  wideOnly?: boolean
}

const iconProps = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

/** De schermen in de navigatie. Nieuwe functies komen hier bij. */
const NAV_ITEMS: NavItem[] = [
  {
    to: '/dashboard',
    label: 'Dashboard',
    icon: (
      <svg {...iconProps}>
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </svg>
    ),
  },
  {
    to: '/invoer',
    label: 'Invoer',
    icon: (
      <svg {...iconProps}>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
    ),
  },
  {
    to: '/contracten',
    label: 'Contracten',
    icon: (
      <svg {...iconProps}>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
        <path d="M14 3v5h5" />
        <path d="M9 13h6M9 17h4" />
      </svg>
    ),
  },
  {
    to: '/adviezen',
    label: 'Adviezen',
    icon: (
      <svg {...iconProps}>
        <path d="M9 18h6M10 21h4" />
        <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3Z" />
      </svg>
    ),
  },
  {
    to: '/rapporten',
    label: 'Rapporten',
    wideOnly: true,
    icon: (
      <svg {...iconProps}>
        <path d="M3 3v18h18" />
        <path d="m7 15 4-4 3 3 5-6" />
      </svg>
    ),
  },
  {
    to: '/profiel',
    label: 'Bedrijfsprofiel',
    wideOnly: true,
    icon: (
      <svg {...iconProps}>
        <path d="M3 21h18" />
        <path d="M5 21V8l7-5 7 5v13" />
        <path d="M9 21v-6h6v6" />
      </svg>
    ),
  },
  {
    to: '/chat',
    label: 'Assistent',
    icon: (
      <svg {...iconProps}>
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
      </svg>
    ),
  },
]

/**
 * Schil rond de ingelogde schermen.
 * - Telefoon: bovenbalk met logo en uitloggen, navigatie onderin.
 * - Breder dan 900px (Tauri, tablet, browser): zijbalk links.
 * Welke variant zichtbaar is, regelt de CSS; er is één navigatie in de DOM.
 */
export function AppLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [loggingOut, setLoggingOut] = useState(false)

  const handleLogout = useCallback(async () => {
    setLoggingOut(true)
    await logout()
    navigate('/login', { replace: true })
  }, [logout, navigate])

  const name = user?.display_name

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
          {NAV_ITEMS.map((item) => (
            <li key={item.to} className={item.wideOnly ? 'nav-item-wide' : undefined}>
              <NavLink to={item.to} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                {item.icon}
                <span>{item.label}</span>
              </NavLink>
            </li>
          ))}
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
