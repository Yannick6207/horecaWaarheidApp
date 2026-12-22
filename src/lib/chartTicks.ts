/** Asverdeling voor grafieken: alleen opmaak, geen berekening van cijfers. */

/** Ronde stap: 1, 2, 2,5 of 5 maal een macht van tien. */
function niceStep(value: number): number {
  if (value <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value) ?? 10
  return step * power
}

/** Asgrenzen in ronde stappen, met 0 altijd als een van de lijnen. */
export function chartTicks(values: number[]): number[] {
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const step = niceStep((high - low || 1000) / 4)
  const min = Math.floor(low / step) * step
  const max = Math.max(Math.ceil(high / step) * step, min + step)
  const ticks: number[] = []
  for (let tick = min; tick <= max + step / 2; tick += step) ticks.push(Math.round(tick * 100) / 100)
  return ticks
}
