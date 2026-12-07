// SAP's costing rule, reproduced in code (never by the AI), and the re-costing with submitted prices.
//
// Rule (worked out from CS03 and the exports, confirmed by the note on the old costing sheets):
//   unit cost of a component = simple average, over every supplier with a SAP price condition valid on the
//   costing date, of (net price / price unit) x MYR rate valid on that date (TCURR: latest rate with
//   valid-from <= date). The SAP condition export rounds prices to 2 decimals; SAP costs with the full
//   price, which is in the Excel price list. The Excel price is used when it agrees with SAP to 2 decimals,
//   otherwise SAP's price is used and the conflict is flagged.
//
// Re-costing as of a date D: start from the prices SAP costed with today (which reproduce SAP's cost),
// replace a supplier's price with its latest APPROVED submission effective on or before D, and use the
// exchange rate valid on D. The set of suppliers is the one SAP costs today.
import type { DatabaseSync } from 'node:sqlite'
import Decimal from 'decimal.js'

const D = (v: Decimal.Value) => new Decimal(v)
const ZERO = new Decimal(0)
const TWO = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

export interface Src { file: string, sheet: string, row: number }
interface Cond { vendor: string, vendor_name: string, material: string, price: string, currency: string, per: number, valid_from: string, valid_to: string, src: Src }
interface Entry { id: number, material: string, vendor: string | null, supplier_name: string, currency: string | null, price: string | null, per: number, effective: string | null, remark: string | null, previous_price: string | null, pending: number, src: Src }
interface Fx { currency: string, valid_from: string, rate: string, src: Src }

export interface Legacy {
  importRun: number
  costingDate: string
  materials: Map<string, string>
  vendors: Map<string, { name: string, country: string, currency: string }>
  fx: Fx[]
  conditions: Map<string, Cond[]>
  entries: Map<string, Entry[]>
  products: Map<string, { description: string, sapTotal: string | null, totalRow: number | null, lines: { item_no: string, component: string, description: string, qty: string, uom: string, unit_cost: string, value: string, src: Src }[] }>
  oldBoms: Map<string, { description: string, costingDate: string | null, total: string | null, file: string, lines: Map<string, { item_no: string, description: string, qty: string, unit_cost: string, ext_cost: string, src: Src, suppliers: { supplier_name: string, vendor: string | null, currency: string, price: string, per: number, myr_per_unit: string, src: Src }[] }> }>
}

let cache: Legacy | null = null
export function invalidateLegacy(): void { cache = null }

const src = (r: Record<string, unknown>): Src => ({ file: String(r.src_file ?? ''), sheet: String(r.src_sheet ?? ''), row: Number(r.src_row ?? 0) })

export function loadLegacy(db: DatabaseSync): Legacy | null {
  const run = db.prepare(`SELECT id, costing_date FROM import_runs WHERE status = 'ok' ORDER BY id DESC LIMIT 1`).get() as { id: number, costing_date: string } | undefined
  if (!run) return null
  if (cache && cache.importRun === run.id) return cache
  const L: Legacy = { importRun: run.id, costingDate: run.costing_date, materials: new Map(), vendors: new Map(), fx: [], conditions: new Map(), entries: new Map(), products: new Map(), oldBoms: new Map() }
  for (const r of db.prepare('SELECT matnr, description FROM materials').all() as { matnr: string, description: string }[]) L.materials.set(r.matnr, r.description)
  for (const r of db.prepare('SELECT lifnr, name, country, currency FROM vendors').all() as { lifnr: string, name: string, country: string, currency: string }[]) L.vendors.set(r.lifnr, r)
  for (const r of db.prepare('SELECT * FROM fx_rates').all() as Record<string, unknown>[]) L.fx.push({ currency: String(r.currency), valid_from: String(r.valid_from), rate: String(r.rate), src: src(r) })
  for (const r of db.prepare('SELECT * FROM price_conditions ORDER BY id').all() as Record<string, unknown>[]) {
    const c = { ...(r as unknown as Cond), src: src(r) }
    L.conditions.set(c.material, [...(L.conditions.get(c.material) ?? []), c])
  }
  for (const r of db.prepare('SELECT * FROM price_list_entries ORDER BY id').all() as Record<string, unknown>[]) {
    const e = { ...(r as unknown as Entry), src: src(r) }
    L.entries.set(e.material, [...(L.entries.get(e.material) ?? []), e])
  }
  for (const p of db.prepare('SELECT * FROM products ORDER BY product').all() as Record<string, string>[]) {
    L.products.set(p.product!, { description: p.description!, sapTotal: p.sap_total ?? null, totalRow: p.total_src_row ? Number(p.total_src_row) : null, lines: [] })
  }
  for (const l of db.prepare('SELECT * FROM costed_lines ORDER BY product, item_no').all() as Record<string, unknown>[]) {
    L.products.get(String(l.product))?.lines.push({ item_no: String(l.item_no), component: String(l.component), description: String(l.description ?? ''), qty: String(l.qty), uom: String(l.uom ?? ''), unit_cost: String(l.unit_cost), value: String(l.value), src: src(l) })
  }
  for (const b of db.prepare('SELECT * FROM old_boms').all() as Record<string, string>[]) {
    L.oldBoms.set(b.product!, { description: b.description ?? '', costingDate: b.costing_date ?? null, total: b.total_material ?? null, file: b.src_file ?? '', lines: new Map() })
  }
  for (const l of db.prepare('SELECT * FROM old_bom_lines').all() as Record<string, unknown>[]) {
    L.oldBoms.get(String(l.product))?.lines.set(String(l.part_no), { item_no: String(l.item_no ?? ''), description: String(l.description ?? ''), qty: String(l.qty), unit_cost: String(l.unit_cost), ext_cost: String(l.ext_cost), src: src(l), suppliers: [] })
  }
  for (const s of db.prepare('SELECT * FROM old_bom_suppliers').all() as Record<string, unknown>[]) {
    L.oldBoms.get(String(s.product))?.lines.get(String(s.part_no))?.suppliers.push({ supplier_name: String(s.supplier_name), vendor: (s.vendor as string) ?? null, currency: String(s.currency), price: String(s.price), per: Number(s.per), myr_per_unit: String(s.myr_per_unit), src: src(s) })
  }
  cache = L
  return L
}

export function fxOn(L: Legacy, currency: string, on: string): { rate: Decimal, src: Src | null, validFrom: string | null } | null {
  if (currency === 'MYR') return { rate: D(1), src: null, validFrom: null }
  let best: Fx | null = null
  for (const r of L.fx) if (r.currency === currency && r.valid_from <= on && (!best || r.valid_from > best.valid_from)) best = r
  return best ? { rate: D(best.rate), src: best.src, validFrom: best.valid_from } : null
}

export interface SupplierCost {
  vendor: string
  supplierName: string
  currency: string
  price: Decimal
  per: number
  fx: Decimal
  fxSrc: Src | null
  unitMyr: Decimal
  priceSrc: Src
  sapSrc: Src
  conflict: string | null
  submissionId?: number | null
}

/** Latest priced, non-pending Excel entry per vendor with effective date <= on. */
function latestEntries(L: Legacy, material: string, on: string): Map<string, Entry> {
  const out = new Map<string, Entry>()
  for (const e of L.entries.get(material) ?? []) {
    if (!e.effective || e.price === null || e.effective > on || e.pending) continue
    const key = e.vendor ?? e.supplier_name
    const cur = out.get(key)
    if (!cur || e.effective > cur.effective! || (e.effective === cur.effective && e.src.row < cur.src.row)) out.set(key, e)
  }
  return out
}

/** The suppliers and prices SAP costs a component with on its costing date. */
export function baselineSuppliers(L: Legacy, material: string): { suppliers: SupplierCost[], issues: string[] } {
  const on = L.costingDate
  const excel = latestEntries(L, material, on)
  const out: SupplierCost[] = []
  const issues: string[] = []
  for (const c of (L.conditions.get(material) ?? []).filter(c => c.valid_from <= on && on <= c.valid_to)) {
    const name = L.vendors.get(c.vendor)?.name ?? c.vendor_name
    const fx = fxOn(L, c.currency, on)
    if (!fx) { issues.push(`No ${c.currency} exchange rate valid on ${on}`); continue }
    const e = excel.get(c.vendor) ?? excel.get(name)
    let price = D(c.price)
    let priceSrc = c.src
    let conflict: string | null = null
    if (e && e.price !== null && e.currency === c.currency && e.per === c.per && TWO(D(e.price)).eq(TWO(D(c.price)))) {
      price = D(e.price); priceSrc = e.src
    }
    else if (e && e.price !== null) {
      conflict = `Excel price list says ${e.price} ${e.currency} per ${e.per} from ${e.effective} but SAP has ${c.price} ${c.currency} per ${c.per}; SAP's price is used`
    }
    out.push({ vendor: c.vendor, supplierName: name, currency: c.currency, price, per: c.per, fx: fx.rate, fxSrc: fx.src, unitMyr: price.div(c.per).times(fx.rate), priceSrc, sapSrc: c.src, conflict })
  }
  return { suppliers: out, issues }
}

export interface ApprovedPrice { id: number, vendor: string, material: string, price: string, currency: string, per: number, effective_date: string, reason: string, reason_code: string, decided_at: string | null, submitted_at: string }

/** Supplier prices as of a date: baseline, overridden by the latest approved submission effective on or before it. */
export function suppliersAsOf(L: Legacy, material: string, on: string, approved: ApprovedPrice[]): SupplierCost[] {
  const base = baselineSuppliers(L, material).suppliers
  return base.map((s) => {
    const sub = approved
      .filter(a => a.vendor === s.vendor && a.material === material && a.effective_date <= on)
      .sort((a, b) => a.effective_date.localeCompare(b.effective_date) || a.id - b.id)
      .pop()
    const currency = sub ? sub.currency : s.currency
    const price = sub ? D(sub.price) : s.price
    const per = sub ? sub.per : s.per
    const fx = fxOn(L, currency, on) ?? { rate: s.fx, src: s.fxSrc, validFrom: null }
    return { ...s, currency, price, per, fx: fx.rate, fxSrc: fx.src, unitMyr: price.div(per).times(fx.rate), submissionId: sub?.id ?? null }
  })
}

export const average = (xs: SupplierCost[]) => (xs.length ? xs.reduce((s, x) => s.plus(x.unitMyr), ZERO).div(xs.length) : null)

/** Rebuild SAP's cost for every BOM line and count the lines that match (shown on the procurement page). */
export function reproductionCheck(L: Legacy, productIds?: string[]): { lines: number, matched: number, maxDiff: string, mismatches: { product: string, component: string, sap: string, rebuilt: string | null }[] } {
  let lines = 0, matched = 0
  let maxDiff = ZERO
  const mismatches: { product: string, component: string, sap: string, rebuilt: string | null }[] = []
  for (const [pid, p] of L.products) {
    if (productIds && !productIds.includes(pid)) continue
    for (const l of p.lines) {
      lines++
      const avg = average(baselineSuppliers(L, l.component).suppliers)
      const diff = avg ? avg.minus(l.unit_cost).abs() : null
      if (diff && diff.lte('0.00001')) matched++
      else mismatches.push({ product: pid, component: l.component, sap: l.unit_cost, rebuilt: avg?.toFixed(5) ?? null })
      if (diff && diff.gt(maxDiff)) maxDiff = diff
    }
  }
  return { lines, matched, maxDiff: maxDiff.toFixed(), mismatches }
}
