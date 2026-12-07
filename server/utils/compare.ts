// Product report for the procurement page. All arithmetic is here, in code, with exact decimals.
// Two stages, each attributed to items and then to suppliers, exchange rates, supplier-list changes and
// quantities, with any residual shown as "unexplained" (never hidden):
//   1. last year (Old Product Bom sheet) -> SAP today (costed BOM export); reasons = 2026 price-list
//      remarks, traced to file / sheet / row (ids R1, R2 ...)
//   2. SAP today -> re-costed as of a date with approved submissions; reasons = the submissions, traced to
//      supplier and date (ids S<submission id>)
import Decimal from 'decimal.js'
import { type ApprovedPrice, type Legacy, type Src, average, baselineSuppliers, suppliersAsOf, reproductionCheck } from './costing'
import { movement, readReason, type ReasonReading } from './reasons'

const D = (v: Decimal.Value) => new Decimal(v)
const ZERO = new Decimal(0)
const r4 = (x: Decimal | null | undefined) => (x === null || x === undefined ? null : x.toDecimalPlaces(4).toFixed(4))
const r5 = (x: Decimal | null | undefined) => (x === null || x === undefined ? null : x.toDecimalPlaces(5).toFixed(5))
const pct = (o: Decimal | null, n: Decimal | null) => (o && n && !o.isZero() ? n.minus(o).div(o).times(100).toDecimalPlaces(2).toFixed(2) : null)

export interface Reason {
  id: string
  kind: 'remark' | 'submission'
  material: string
  supplier: string
  effective: string | null
  text: string | null
  reasonCode?: string
  priceBefore: string | null
  priceAfter: string | null
  currency: string | null
  per: number
  changePct: string | null
  movement: string | null
  reading: ReasonReading
  contribution: string
  source: Src | null              // remarks: file / sheet / row
  submission?: { id: number, supplier: string, submittedAt: string, decidedAt: string | null, effective: string }
}

export interface Driver {
  kind: 'supplier' | 'supplier_mix' | 'quantity' | 'component_added' | 'component_removed' | 'unexplained'
  supplier?: string
  contribution: string
  priceEffect?: string
  fxEffect?: string
  oldPrice?: string | null
  newPrice?: string | null
  currency?: string
  per?: number
  priceChangePct?: string | null
  reasonIds: string[]
  conflict?: string | null
  note?: string
  unexplained?: string
}

export interface ItemReport {
  itemNo: string
  material: string
  description: string
  qty: string
  uom: string
  oldUnit: string | null
  sapUnit: string
  recostUnit: string | null
  oldExt: string
  sapExt: string
  recostExt: string
  deltaYear: string
  deltaSubmissions: string
  status: 'up' | 'down' | 'unchanged' | 'added' | 'removed'
  driversYear: Driver[]
  driversSubmissions: Driver[]
  sources: { old: Src | null, sap: Src }
  suppliersNow: { supplier: string, currency: string, price: string, per: number, unitMyr: string, conflict: string | null, submissionId: number | null }[]
}

class Book {
  items = new Map<string, Reason>()
  private n = 0
  add(r: Omit<Reason, 'id'>, id?: string): Reason {
    const rec = { ...r, id: id ?? `R${++this.n}` } as Reason
    this.items.set(rec.id, rec)
    return rec
  }
}

/** Remarks for one supplier's price-list rows with effective date in (start, end]. */
function yearEvents(L: Legacy, material: string, vendor: string | null, name: string, start: string, end: string, book: Book): Reason[] {
  const rows = (L.entries.get(material) ?? [])
    .filter(e => (vendor ? e.vendor === vendor : e.supplier_name === name) && e.effective)
    .sort((a, b) => a.effective!.localeCompare(b.effective!) || a.src.row - b.src.row)
  const out: Reason[] = []
  let prev: string | null = null
  for (const e of rows) {
    if (e.effective! > start && e.effective! <= end) {
      const before = e.previous_price ?? prev
      const mv = e.price !== null ? movement(before, e.price) : null
      out.push(book.add({
        kind: 'remark', material, supplier: name, effective: e.effective, text: e.remark, priceBefore: before, priceAfter: e.price, currency: e.currency, per: e.per,
        changePct: before && e.price ? pct(D(before), D(e.price)) : null, movement: mv, reading: readReason(e.remark, mv), contribution: '0', source: e.src,
      }))
    }
    if (e.price !== null) prev = e.price
  }
  return out
}

/** Share a supplier's price effect across its price steps, in proportion to each step. */
function allocate(events: Reason[], effect: Decimal): void {
  const steps = events.map(e => (e.priceBefore !== null && e.priceAfter !== null ? D(e.priceAfter).minus(e.priceBefore) : ZERO))
  const total = steps.reduce((s, x) => s.plus(x), ZERO)
  events.forEach((e, i) => { e.contribution = total.isZero() ? '0' : r4(effect.times(steps[i]!).div(total))! })
}

const unusable = (rs: Reason[]) => rs.every(r => !['ok', 'uncertain'].includes(r.reading.quality))

export function compareProduct(L: Legacy, product: string, asOf: string, approved: ApprovedPrice[], subInfo: Map<number, { supplierName: string, submittedAt: string, decidedAt: string | null, reason: string, reasonCode: string, previousPrice: string | null }>) {
  const p = L.products.get(product)
  if (!p) return null
  const old = L.oldBoms.get(product) ?? null
  const sapDate = L.costingDate
  const oldDate = old?.costingDate ?? `${Number(sapDate.slice(0, 4)) - 1}-12-31`
  const book = new Book()
  const items: ItemReport[] = []
  const cautions: string[] = []
  let oldTotal = ZERO, sapTotal = ZERO, recostTotal = ZERO
  const seenOld = new Set<string>()

  for (const line of p.lines) {
    const mat = line.component
    const qty = D(line.qty)
    const base = baselineSuppliers(L, mat).suppliers
    const now = suppliersAsOf(L, mat, asOf, approved)
    const recostUnit = average(now)
    const sapUnit = D(line.unit_cost)
    const sapExt = D(line.value)
    // re-costed extension: SAP's own value plus the change in unit cost (keeps SAP's rounding of the base)
    const baseUnit = average(base)
    const recostExt = recostUnit && baseUnit ? sapExt.plus(qty.times(recostUnit.minus(baseUnit))) : sapExt
    sapTotal = sapTotal.plus(sapExt)
    recostTotal = recostTotal.plus(recostExt)
    for (const s of base) if (s.conflict) cautions.push(`${mat} ${s.supplierName}: ${s.conflict}`)

    const o = old?.lines.get(mat) ?? null
    const driversYear: Driver[] = []
    let deltaYear: Decimal
    if (!o) {
      deltaYear = sapExt
      driversYear.push({ kind: 'component_added', contribution: r4(sapExt)!, reasonIds: [], note: "In this year's SAP BOM but not in last year's costing sheet" })
    }
    else {
      seenOld.add(mat)
      oldTotal = oldTotal.plus(o.ext_cost)
      deltaYear = sapExt.minus(o.ext_cost)
      const qtyEffect = qty.minus(o.qty).times(o.unit_cost)
      if (!qtyEffect.isZero()) driversYear.push({ kind: 'quantity', contribution: r4(qtyEffect)!, reasonIds: [], note: `Quantity per product changed from ${o.qty} to ${line.qty}` })
      const oldBy = new Map(o.suppliers.map(s => [s.vendor ?? s.supplier_name, s]))
      const newBy = new Map(base.map(s => [s.vendor, s]))
      const n = D(Math.max(base.length, 1))
      let common = ZERO
      for (const [key, s] of newBy) {
        const os = oldBy.get(key) ?? [...oldBy.values()].find(x => x.supplier_name === s.supplierName)
        if (!os) continue
        const total = qty.times(s.unitMyr.minus(os.myr_per_unit)).div(n)
        common = common.plus(total)
        const oldUnitPrice = D(os.price).div(os.per)
        const oldFx = oldUnitPrice.isZero() ? D(1) : D(os.myr_per_unit).div(oldUnitPrice)
        const newUnitPrice = s.price.div(s.per)
        const sameCur = os.currency === s.currency
        const priceEffect = sameCur ? qty.times(newUnitPrice.minus(oldUnitPrice)).times(oldFx).div(n) : total
        const fxEffect = total.minus(priceEffect)
        const events = yearEvents(L, mat, s.vendor, s.supplierName, oldDate, sapDate, book)
        allocate(events, priceEffect)
        const moved = !sameCur || newUnitPrice.minus(oldUnitPrice).abs().gt('0.000001')
        const d: Driver = {
          kind: 'supplier', supplier: s.supplierName, contribution: r4(total)!, priceEffect: r4(priceEffect)!, fxEffect: r4(fxEffect)!,
          oldPrice: r5(D(os.price)), newPrice: r5(s.price), currency: s.currency, per: s.per, priceChangePct: sameCur ? pct(oldUnitPrice, newUnitPrice) : null,
          reasonIds: events.map(e => e.id), conflict: s.conflict,
        }
        if (moved && !events.length) d.unexplained = 'Price changed but the price list has no 2026 row for this supplier: no reason recorded'
        else if (moved && unusable(events)) d.unexplained = 'Price changed but no usable reason was recorded'
        driversYear.push(d)
      }
      const itemDelta = qty.times((average(base) ?? ZERO).minus(o.unit_cost))
      const added = [...newBy.values()].filter(s => !oldBy.has(s.vendor) && ![...oldBy.values()].some(x => x.supplier_name === s.supplierName))
      const removed = [...oldBy.values()].filter(x => !newBy.has(x.vendor ?? '') && !base.some(s => s.supplierName === x.supplier_name))
      if (added.length || removed.length) {
        const ev = added.flatMap(s => yearEvents(L, mat, s.vendor, s.supplierName, oldDate, sapDate, book))
        driversYear.push({
          kind: 'supplier_mix', contribution: r4(itemDelta.minus(common))!, reasonIds: ev.map(e => e.id),
          note: 'The average now covers a different set of suppliers' + (added.length ? `; added ${added.map(s => s.supplierName).join(', ')}` : '') + (removed.length ? `; no longer quoted ${removed.map(s => s.supplier_name).join(', ')}` : ''),
        })
      }
      const explained = driversYear.reduce((s, d) => s.plus(d.contribution), ZERO)
      const residual = deltaYear.minus(explained)
      if (residual.abs().gt('0.0005')) driversYear.push({ kind: 'unexplained', contribution: r4(residual)!, reasonIds: [], note: "Rounding in SAP or a price SAP has that the files do not explain" })
    }

    // stage 2: SAP today -> re-costed with approved submissions
    const driversSub: Driver[] = []
    const n2 = D(Math.max(now.length, 1))
    for (const s of now) {
      const b = base.find(x => x.vendor === s.vendor)!
      const total = qty.times(s.unitMyr.minus(b.unitMyr)).div(n2)
      if (total.abs().lt('0.00005')) continue
      const sameCur = s.currency === b.currency
      const priceEffect = sameCur ? qty.times(s.price.div(s.per).minus(b.price.div(b.per))).times(b.fx).div(n2) : total
      const ids: string[] = []
      if (s.submissionId) {
        const info = subInfo.get(s.submissionId)
        const sub = approved.find(a => a.id === s.submissionId)!
        const mv = movement(b.price.div(b.per).toFixed(), s.price.div(s.per).toFixed())
        const rec = book.add({
          kind: 'submission', material: mat, supplier: s.supplierName, effective: sub.effective_date, text: sub.reason, reasonCode: sub.reason_code,
          priceBefore: r5(b.price), priceAfter: r5(s.price), currency: s.currency, per: s.per, changePct: sameCur ? pct(b.price.div(b.per), s.price.div(s.per)) : null,
          movement: mv, reading: readReason(sub.reason, mv), contribution: r4(priceEffect)!, source: null,
          submission: { id: sub.id, supplier: s.supplierName, submittedAt: info?.submittedAt ?? sub.submitted_at, decidedAt: info?.decidedAt ?? sub.decided_at, effective: sub.effective_date },
        }, `S${sub.id}`)
        ids.push(rec.id)
      }
      driversSub.push({
        kind: 'supplier', supplier: s.supplierName, contribution: r4(total)!, priceEffect: r4(priceEffect)!, fxEffect: r4(total.minus(priceEffect))!,
        oldPrice: r5(b.price), newPrice: r5(s.price), currency: s.currency, per: s.per, priceChangePct: sameCur ? pct(b.price.div(b.per), s.price.div(s.per)) : null,
        reasonIds: ids, note: s.submissionId ? undefined : 'Exchange rate on the chosen date differs from the costing date',
      })
    }
    const deltaSub = recostExt.minus(sapExt)
    const status: ItemReport['status'] = !o ? 'added' : deltaYear.plus(deltaSub).gt('0.00005') ? 'up' : deltaYear.plus(deltaSub).lt('-0.00005') ? 'down' : 'unchanged'
    items.push({
      itemNo: line.item_no, material: mat, description: line.description, qty: line.qty, uom: line.uom,
      oldUnit: o ? r5(D(o.unit_cost)) : null, sapUnit: r5(sapUnit)!, recostUnit: r5(recostUnit), oldExt: o ? r4(D(o.ext_cost))! : '0.0000',
      sapExt: r4(sapExt)!, recostExt: r4(recostExt)!, deltaYear: r4(deltaYear)!, deltaSubmissions: r4(deltaSub)!, status,
      driversYear, driversSubmissions: driversSub, sources: { old: o?.src ?? null, sap: line.src },
      suppliersNow: now.map(s => ({ supplier: s.supplierName, currency: s.currency, price: s.price.toFixed(), per: s.per, unitMyr: r5(s.unitMyr)!, conflict: s.conflict, submissionId: s.submissionId ?? null })),
    })
  }
  for (const [mat, o] of old?.lines ?? []) {
    if (seenOld.has(mat)) continue
    oldTotal = oldTotal.plus(o.ext_cost)
    const neg = D(o.ext_cost).neg()
    items.push({
      itemNo: o.item_no, material: mat, description: o.description, qty: o.qty, uom: '', oldUnit: r5(D(o.unit_cost)), sapUnit: '0', recostUnit: null,
      oldExt: r4(D(o.ext_cost))!, sapExt: '0.0000', recostExt: '0.0000', deltaYear: r4(neg)!, deltaSubmissions: '0.0000', status: 'removed',
      driversYear: [{ kind: 'component_removed', contribution: r4(neg)!, reasonIds: [], note: "In last year's costing sheet but not in this year's SAP BOM" }],
      driversSubmissions: [], sources: { old: o.src, sap: { file: '', sheet: '', row: 0 } }, suppliersNow: [],
    })
  }
  const order = (x: ItemReport) => D(x.deltaYear).plus(x.deltaSubmissions).abs().neg().toNumber()
  items.sort((a, b) => order(a) - order(b))
  const repro = reproductionCheck(L, [product])
  return {
    product, description: p.description, dates: { old: oldDate, sap: sapDate, asOf },
    totals: { old: old ? r4(oldTotal) : null, sap: r4(sapTotal)!, recost: r4(recostTotal)!, sapReported: p.sapTotal, oldSheet: old?.total ?? null },
    deltas: {
      year: old ? r4(sapTotal.minus(oldTotal))! : null, yearPct: old ? pct(oldTotal, sapTotal) : null,
      submissions: r4(recostTotal.minus(sapTotal))!, submissionsPct: pct(sapTotal, recostTotal),
      total: old ? r4(recostTotal.minus(oldTotal))! : null, totalPct: old ? pct(oldTotal, recostTotal) : null,
    },
    reproduction: repro,
    hasOldBom: !!old,
    oldFile: old?.file ?? null,
    items,
    reasons: Object.fromEntries(book.items),
    cautions: [...new Set(cautions)],
  }
}

export type ProductReport = NonNullable<ReturnType<typeof compareProduct>>
