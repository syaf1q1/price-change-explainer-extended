// Exact decimal money (PR-3). Values travel as strings and are computed with decimal.js.
import Decimal from 'decimal.js'

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export { Decimal }
export const D = (v: Decimal.Value) => new Decimal(v)
export const ZERO = new Decimal(0)

/** Canonical text form for storage: no exponent, trailing zeros removed. */
export function money(v: Decimal.Value): string {
  const d = new Decimal(v)
  return d.toFixed()
}

/** Round to n places for display or comparison (half up, like SAP). */
export function round(v: Decimal.Value, places = 4): string {
  return new Decimal(v).toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed(places)
}

export function pct(oldV: Decimal.Value | null | undefined, newV: Decimal.Value | null | undefined): string | null {
  if (oldV === null || oldV === undefined || newV === null || newV === undefined) return null
  const o = new Decimal(oldV)
  if (o.isZero()) return null
  return new Decimal(newV).minus(o).div(o).times(100).toDecimalPlaces(2).toFixed(2)
}

/** A price as a supplier may type it: up to 12 digits and 5 decimals, positive. */
export const PRICE_PATTERN = /^\d{1,12}(\.\d{1,5})?$/

export function isPrice(s: string): boolean {
  return PRICE_PATTERN.test(s) && new Decimal(s).gt(0)
}
