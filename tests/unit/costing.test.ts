import { describe, it, expect, beforeAll } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import Decimal from 'decimal.js'
import { migrate } from '../../server/utils/db'
import { runImport } from '../../server/legacy/import'
import { loadLegacy, invalidateLegacy, baselineSuppliers, type ApprovedPrice, type Legacy } from '../../server/utils/costing'
import { compareProduct } from '../../server/utils/compare'

let L: Legacy
beforeAll(async () => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  invalidateLegacy()
  const r = await runImport(db, resolve('sample_data/exports'), resolve('sample_data/company_files'), { sample: true })
  expect(r.ok).toBe(true)
  L = loadLegacy(db)!
})

const sum = (xs: string[]) => xs.reduce((s, x) => s.plus(x), new Decimal(0))

describe('re-costing and comparison', () => {
  it('compares last year with SAP today for the rice cooker', () => {
    const rep = compareProduct(L, '200001', L.costingDate, [], new Map())!
    expect(rep.totals.old).toBe('58.0214')
    expect(rep.totals.sap).toBe('61.6005')
    expect(rep.deltas.year).toBe('3.5791')
    expect(rep.deltas.submissions).toBe('0.0000')
    expect(rep.reproduction.matched).toBe(rep.reproduction.lines)
  })

  it('attributes every ringgit of each item to a driver', () => {
    const rep = compareProduct(L, '200001', L.costingDate, [], new Map())!
    for (const it of rep.items) {
      const drivers = sum(it.driversYear.map(d => d.contribution))
      expect(drivers.minus(it.deltaYear).abs().toNumber()).toBeLessThanOrEqual(0.0006)
    }
    expect(sum(rep.items.map(i => i.deltaYear)).toFixed(4)).toBe(rep.deltas.year)
  })

  it('cites 2026 remarks with file, sheet and row', () => {
    const rep = compareProduct(L, '200001', L.costingDate, [], new Map())!
    const remarks = Object.values(rep.reasons).filter(r => r.kind === 'remark')
    expect(remarks.length).toBeGreaterThan(10)
    for (const r of remarks) {
      expect(r.source?.file).toMatch(/^PriceList_/)
      expect(r.source?.row).toBeGreaterThan(0)
      expect(r.effective! > '2025-12-31' && r.effective! <= L.costingDate).toBe(true)
    }
  })

  it('applies an approved submission from its effective date, exactly', () => {
    const base = baselineSuppliers(L, '100012').suppliers
    const s = base.find(x => x.currency === 'MYR')!
    const newPrice = s.price.plus('0.50')
    const approved: ApprovedPrice[] = [{ id: 7, vendor: s.vendor, material: '100012', price: newPrice.toFixed(), currency: 'MYR', per: s.per, effective_date: '2027-01-01', reason: 'Copper price increase (LME)', reason_code: 'metal', decided_at: null, submitted_at: '2026-12-01T00:00:00Z' }]
    const before = compareProduct(L, '200001', '2026-12-31', approved, new Map())!
    expect(before.deltas.submissions).toBe('0.0000') // not yet in effect
    const after = compareProduct(L, '200001', '2027-01-01', approved, new Map())!
    const expected = new Decimal('0.50').div(s.per).div(base.length) // qty 1, averaged over the suppliers
    const item = after.items.find(i => i.material === '100012')!
    expect(new Decimal(item.deltaSubmissions).minus(expected).abs().toNumber()).toBeLessThan(0.00006)
    const reason = after.reasons.S7!
    expect(reason.kind).toBe('submission')
    expect(reason.submission?.effective).toBe('2027-01-01')
    expect(reason.reading.theme).toBe('metal')
  })
})
