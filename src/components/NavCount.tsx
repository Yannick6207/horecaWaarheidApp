/** Aantal naast een menu-item, bijv. het aantal te bevestigen kostenposten. Niets bij 0. */
export function NavCount({ count, label }: { count: number; label: string }) {
  if (count <= 0) return null
  const shown = count > 99 ? '99+' : String(count)
  return (
    <span className="nav-count">
      <span aria-hidden="true">{shown}</span>
      <span className="visually-hidden">
        {' '}
        ({count} {label})
      </span>
    </span>
  )
}
