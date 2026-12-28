/** Vorige / Pagina x van y / Volgende. Niets bij één pagina. */
export function Pagination({ label, page, totalPages, onPage }: { label: string; page: number; totalPages: number; onPage: (page: number) => void }) {
  if (totalPages <= 1) return null

  return (
    <nav className="pagination" aria-label={label}>
      <button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Vorige
      </button>
      <span>
        Pagina {page} van {totalPages}
      </span>
      <button className="button button-secondary" type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Volgende
      </button>
    </nav>
  )
}
