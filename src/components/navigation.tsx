import type { ReactNode } from 'react'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
  /** Alleen in de zijbalk (vanaf 900px); op de telefoon via "Meer". */
  wideOnly?: boolean
  /** Alleen in de onderbalk op de telefoon. */
  narrowOnly?: boolean
}

export interface MoreItem extends NavItem {
  description: string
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

const icons = {
  dashboard: (
    <svg {...iconProps}>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </svg>
  ),
  financial: (
    <svg {...iconProps}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  ),
  contracts: (
    <svg {...iconProps}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  ),
  advice: (
    <svg {...iconProps}>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3Z" />
    </svg>
  ),
  reports: (
    <svg {...iconProps}>
      <path d="M3 3v18h18" />
      <path d="m7 15 4-4 3 3 5-6" />
    </svg>
  ),
  profile: (
    <svg {...iconProps}>
      <path d="M3 21h18" />
      <path d="M5 21V8l7-5 7 5v13" />
      <path d="M9 21v-6h6v6" />
    </svg>
  ),
  settings: (
    <svg {...iconProps}>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  ),
  subscription: (
    <svg {...iconProps}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18M7 15h4" />
    </svg>
  ),
  chat: (
    <svg {...iconProps}>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
    </svg>
  ),
  more: (
    <svg {...iconProps}>
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
    </svg>
  ),
}

/** De schermen onder "Meer" op de telefoon (vanaf 900px in de zijbalk). Nieuwe functies komen hier bij. */
export const MORE_ITEMS: MoreItem[] = [
  { to: '/adviezen', label: 'Adviezen', icon: icons.advice, wideOnly: true, description: 'Adviezen op basis van je cijfers' },
  { to: '/rapporten', label: 'Rapporten', icon: icons.reports, wideOnly: true, description: 'Trends, grafiek en exporteren' },
  { to: '/profiel', label: 'Bedrijfsprofiel', icon: icons.profile, wideOnly: true, description: 'Bedrijfsgegevens en KPI-richtlijnen' },
  { to: '/instellingen', label: 'Instellingen', icon: icons.settings, wideOnly: true, description: 'Meldingen, beveiliging en export' },
  { to: '/abonnement', label: 'Abonnement', icon: icons.subscription, wideOnly: true, description: 'Status, verbruik, betalingen en facturen' },
]

export const MORE_PATH = '/meer'

/** De navigatie: onderbalk op de telefoon, zijbalk vanaf 900px. */
export const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: icons.dashboard },
  { to: '/invoer', label: 'Invoer', icon: icons.financial },
  { to: '/contracten', label: 'Contracten', icon: icons.contracts },
  ...MORE_ITEMS,
  { to: '/chat', label: 'Assistent', icon: icons.chat },
  { to: MORE_PATH, label: 'Meer', icon: icons.more, narrowOnly: true },
]

/** Of "Meer" actief is: op /meer en op de schermen die eronder vallen. */
export function isMorePath(pathname: string): boolean {
  return [MORE_PATH, ...MORE_ITEMS.map((item) => item.to)].some((path) => pathname === path || pathname.startsWith(`${path}/`))
}
