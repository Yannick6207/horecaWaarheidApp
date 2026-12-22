import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { ReportRow } from '../api/reports'
import { chartTicks } from '../lib/chartTicks'
import { formatEuro } from '../lib/format'

/**
 * Lijngrafiek van omzet en nettowinst, zonder library.
 *
 * Alleen opmaak: de bedragen komen ongewijzigd uit de API. Eén y-as voor beide
 * reeksen (allebei euro's), met nul altijd in beeld. Aanwijzen, tikken of de
 * pijltjestoetsen kiezen een periode; de uitlezing boven de grafiek toont dan
 * beide bedragen. Dezelfde cijfers staan ook in de tabel onder de grafiek.
 * De grafiek tekent op de echte breedte, zodat de astekst op een telefoon even
 * groot blijft als op een breed scherm.
 */

const DEFAULT_WIDTH = 640
const H = 220
const PAD = { top: 12, right: 24, bottom: 28, left: 56 }
const PLOT_H = H - PAD.top - PAD.bottom

const SERIES = [
  { key: 'omzet', label: 'Omzet', color: '#2563eb' },
  { key: 'nettowinst', label: 'Nettowinst', color: '#16a34a' },
] as const

const compact = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 })

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width)
      if (next > 0) setWidth(next)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

export function ReportChart({ rows }: { rows: ReportRow[] }) {
  // De API geeft de nieuwste periode eerst; de grafiek loopt van oud naar nieuw.
  const points = [...rows].reverse()
  const [active, setActive] = useState<number | null>(null)
  const [ref, W] = useWidth()

  if (points.length === 0) return null

  const PLOT_W = W - PAD.left - PAD.right
  const ticks = chartTicks(points.flatMap((row) => [row.omzet, row.nettowinst]))
  const min = ticks[0]
  const max = ticks[ticks.length - 1]
  const range = max - min

  const x = (index: number) => PAD.left + (points.length === 1 ? PLOT_W / 2 : (index / (points.length - 1)) * PLOT_W)
  const y = (value: number) => PAD.top + ((max - value) / range) * PLOT_H

  const select = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width === 0) return
    const svgX = ((event.clientX - box.left) / box.width) * W
    const step = points.length === 1 ? 1 : PLOT_W / (points.length - 1)
    const index = Math.round((svgX - PAD.left) / step)
    setActive(Math.min(points.length - 1, Math.max(0, index)))
  }

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const current = active ?? points.length - 1
    setActive(Math.min(points.length - 1, Math.max(0, current + (event.key === 'ArrowRight' ? 1 : -1))))
  }

  const shown = points[active ?? points.length - 1]

  return (
    <div className="report-chart" ref={ref}>
      <div className="report-chart-head">
        <ul className="chart-legend" aria-label="Legenda">
          {SERIES.map((series) => (
            <li key={series.key}>
              <span className="chart-key" style={{ background: series.color }} aria-hidden="true" />
              {series.label}
            </li>
          ))}
        </ul>
        <p className="chart-readout" aria-live="polite">
          <span className="muted small">{shown.label}</span>
          {SERIES.map((series) => (
            <span key={series.key} className="chart-readout-value">
              <span className="chart-key" style={{ background: series.color }} aria-hidden="true" />
              <strong>{formatEuro(shown[series.key])}</strong> <span className="muted small">{series.label.toLowerCase()}</span>
            </span>
          ))}
        </p>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Omzet en nettowinst per periode. Gebruik de pijltjestoetsen om een periode te kiezen; de cijfers staan ook in de tabel."
        tabIndex={0}
        onPointerMove={select}
        onPointerDown={select}
        onPointerLeave={() => setActive(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line className={tick === 0 ? 'chart-baseline' : 'chart-grid'} x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} />
            <text className="chart-axis" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">
              {compact.format(tick)}
            </text>
          </g>
        ))}

        {points.map((row, index) => (
          <text key={row.key} className="chart-axis" x={x(index)} y={H - 8} textAnchor="middle">
            {row.short_label}
          </text>
        ))}

        {active !== null && <line className="chart-crosshair" x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + PLOT_H} />}

        {SERIES.map((series) => (
          <g key={series.key}>
            <polyline
              fill="none"
              stroke={series.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={points.map((row, index) => `${x(index)},${y(row[series.key])}`).join(' ')}
            />
            {points.map((row, index) => (
              <circle
                key={row.key}
                className="chart-point"
                cx={x(index)}
                cy={y(row[series.key])}
                r={active === index ? 5 : 4}
                fill={series.color}
              />
            ))}
          </g>
        ))}
      </svg>
    </div>
  )
}
