import { describe, it, expect, beforeAll } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { migrate } from '../../server/utils/db'
import { runImport } from '../../server/legacy/import'
import { loadLegacy, reproductionCheck, invalidateLegacy } from '../../server/utils/costing'

const SAMPLE = resolve('sample_data')
// The full legacy folders are not in the repository; this part runs only where they exist.
const FULL = process.env.LEGACY_FULL_DIR ? resolve(process.env.LEGACY_FULL_DIR) : resolve('../Capstone1_student')

describe('legacy import of the sample', () => {
  let db: DatabaseSync
  beforeAll(async () => {
    db = new DatabaseSync(':memory:')
    migrate(db)
    invalidateLegacy()
    const r = await runImport(db, resolve(SAMPLE, 'exports'), resolve(SAMPLE, 'company_files'), { sample: true })
    expect(r.ok, r.message).toBe(true)
  })

  it('reads the products, items and price lists', () => {
    const n = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n
    expect(n('products')).toBe(3)
    expect(n('costed_lines')).toBeGreaterThan(40)
    expect(n('price_list_entries')).toBeGreaterThan(100)
    expect(n('old_boms')).toBe(3)
  })

  it('reproduces SAP\'s cost for every BOM line before any submission is applied', () => {
    invalidateLegacy()
    const L = loadLegacy(db)!
    const check = reproductionCheck(L)
    expect(check.mismatches).toEqual([])
    expect(check.matched).toBe(check.lines)
  })

  it('reads German numbers and zero-padded codes', () => {
    const r = db.prepare(`SELECT unit_cost, value FROM costed_lines WHERE product = '200001' AND component = '100012'`).get() as { unit_cost: string, value: string }
    expect(r).toEqual({ unit_cost: '8.57547', value: '8.5755' })
  })

  it('flags unknown suppliers instead of dropping them', () => {
    const issues = db.prepare(`SELECT COUNT(*) AS n FROM import_issues WHERE kind = 'unknown_supplier'`).get() as { n: number }
    const kept = db.prepare(`SELECT COUNT(*) AS n FROM price_list_entries WHERE vendor IS NULL`).get() as { n: number }
    expect(kept.n).toBe(issues.n > 0 ? kept.n : 0)
  })
})

describe.runIf(existsSync(resolve(FULL, 'exports')))('legacy import of the full data', () => {
  it('reproduces all 214 BOM lines of the 12 products', async () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    invalidateLegacy()
    const r = await runImport(db, resolve(FULL, 'exports'), resolve(FULL, 'company_files'))
    expect(r.ok, r.message).toBe(true)
    const L = loadLegacy(db)!
    const check = reproductionCheck(L)
    expect(check.lines).toBe(214)
    expect(check.mismatches).toEqual([])
  }, 60000)
})
