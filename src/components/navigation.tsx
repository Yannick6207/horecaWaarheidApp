import type { ReactNode } from 'react'
import type { UserPermissions } from '../api/types'
import { NO_PERMISSIONS } from '../auth/permissions'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
  /** Alleen in de zijbalk (vanaf 900px); op de telefoon via "Meer". */
  wideOnly?: boolean
  /** Alleen in de onderbalk op de telefoon. */
  narrowOnly?: boolean
  /** Ook actief op deze paden en de schermen eronder (bijv. Invoer op /kassa). */
  activeFor?: string[]
  /** Toont een aantal naast het item (costs = te bevestigen kostenposten). */
  count?: 'costs'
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
  support: (
    <svg {...iconProps}>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="3" y="14" width="4" height="6" rx="1.5" />
      <rect x="17" y="14" width="4" height="6" rx="1.5" />
      <path d="M19 20a3 3 0 0 1-3 2h-2" />
    </svg>
  ),
  notes: (
    <svg {...iconProps}>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V3h6v1" />
      <path d="m9 12 2 2 4-4M9 17h6" />
    </svg>
  ),
  costs: (
    <svg {...iconProps}>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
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

/**
 * Kassakoppeling: niet in het menu, maar via de knop op Financiële invoer
 * (alleen als er een kassa te koppelen is, usePosAvailable). Daar valt het
 * scherm ook onder: "Invoer" licht op.
 */
export const POS_PATH = '/kassa'

/** De schermen onder "Meer" op de telefoon (vanaf 900px in de zijbalk). Nieuwe functies komen hier bij. */
export const COSTS_PATH = '/kosten'

export const MORE_ITEMS: MoreItem[] = [
  { to: COSTS_PATH, label: 'Kosten', icon: icons.costs, wideOnly: true, count: 'costs', description: 'Losse kosten bevestigen, wijzigen of weigeren' },
  { to: '/adviezen', label: 'Adviezen', icon: icons.advice, wideOnly: true, description: 'Adviezen op basis van je cijfers' },
  { to: '/rapporten', label: 'Rapporten', icon: icons.reports, wideOnly: true, description: 'Trends, grafiek en exporteren' },
  { to: '/profiel', label: 'Bedrijfsprofiel', icon: icons.profile, wideOnly: true, description: 'Bedrijfsgegevens en KPI-richtlijnen' },
  { to: '/instellingen', label: 'Instellingen', icon: icons.settings, wideOnly: true, description: 'Meldingen, beveiliging en export' },
  { to: '/abonnement', label: 'Abonnement', icon: icons.subscription, wideOnly: true, description: 'Status, verbruik, betalingen en facturen' },
]

export const MORE_PATH = '/meer'

/** Backoffice-notities, alleen voor beheerders (permissions.notes), zoals op de website. */
export const NOTES_ITEM: MoreItem = {
  to: '/notities',
  label: 'Notities',
  icon: icons.notes,
  wideOnly: true,
  description: 'Interne taken en notities (alleen beheerders)',
}

/** Supportpaneel voor beheerders en medewerkers; staat op de plek van de assistent, net als op de website. */
export const SUPPORT_ITEM: NavItem = { to: '/support', label: 'Support', icon: icons.support }
const CHAT_ITEM: NavItem = { to: '/chat', label: 'Assistent', icon: icons.chat }

/** De schermen onder "Meer" voor deze gebruiker. */
export function moreItemsFor(permissions: UserPermissions): MoreItem[] {
  return permissions.notes ? [...MORE_ITEMS, NOTES_ITEM] : MORE_ITEMS
}

/** De navigatie voor deze gebruiker: onderbalk op de telefoon, zijbalk vanaf 900px. */
export function navItemsFor(permissions: UserPermissions): NavItem[] {
  return [
    { to: '/dashboard', label: 'Dashboard', icon: icons.dashboard },
    { to: '/invoer', label: 'Invoer', icon: icons.financial, activeFor: [POS_PATH] },
    { to: '/contracten', label: 'Contracten', icon: icons.contracts },
    ...moreItemsFor(permissions),
    permissions.support ? SUPPORT_ITEM : CHAT_ITEM,
    // Op de telefoon staat het aantal te bevestigen kosten op "Meer", want Kosten zit daaronder.
    { to: MORE_PATH, label: 'Meer', icon: icons.more, narrowOnly: true, count: 'costs' },
  ]
}

/** De navigatie van een klant. */
export const NAV_ITEMS: NavItem[] = navItemsFor(NO_PERMISSIONS)

/** Of "Meer" actief is: op /meer en op de schermen die eronder vallen. */
export function isMorePath(pathname: string): boolean {
  return [MORE_PATH, ...MORE_ITEMS.map((item) => item.to), NOTES_ITEM.to].some((path) => pathname === path || pathname.startsWith(`${path}/`))
}
