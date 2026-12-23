import type { ReactNode } from 'react'
import { Link } from 'react-router'

/** Terug naar het bovenliggende scherm, met een chevron in de stijl van de navigatie-iconen. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="back-link" to={to}>
      <svg
        className="back-link-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
      <span>{children}</span>
    </Link>
  )
}
