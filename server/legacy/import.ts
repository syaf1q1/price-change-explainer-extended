// Import job (PR-9): reads the exported SAP files and the company's Excel files (read only, never
// changed) and replaces the legacy tables in one transaction. It can be run again at any time; the
// system's own data (users, submissions, audit) is never touched by it. Unknown suppliers and items are
// stored with an issue, not dropped.
import { join } from 'node:path'
import { existsSync, statSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { loadSap, missingSapFiles } from './sap'
import { SupplierMatcher } from './suppliers'
import { loadPriceLists } from './pricelists'
import { loadOldBoms } from './oldbom'
import { type Issue, listFiles } from './util'

export interface ImportResult { ok: boolean, runId: number, counts: Record<string, number>, message: string }

export function findSubfolder(root: string, names: string[]): string | null {
  for (const n of names) {
    const p = join(root, n)
    if (existsSync(p) && statSync(p).isDirectory()) return p
  }
  return null
}

/** Plain-language description of what a folder holds (first-run pop-up and admin page). */
export function describeFolders(exportsDir: string | null, companyDir: string | null) {
  const out: { exports: { ok: boolean, message: string }, company: { ok: boolean, message: string } } = {
    exports: { ok: false, message: 'No folder chosen' }, company: { ok: false, message: 'No folder chosen' },
  }
  if (exportsDir) {
    if (!existsSync(exportsDir)) out.exports.message = 'Folder not found'
    else {
      const missing = missingSapFiles(exportsDir)
      out.exports = missing.length
        ? { ok: false, message: `Missing ${missing.join(', ')}` }
        : { ok: true, message: 'Found all 6 SAP export files' }
    }
  }
  if (companyDir) {
    if (!existsSync(companyDir)) out.company.message = 'Folder not found'
    else {
      const pl = findSubfolder(companyDir, ['price_lists', 'Price Lists', 'price lists'])
      const ob = findSubfolder(companyDir, ['Old Product Bom', 'old_product_bom', 'Old Product BOM'])
      const nPl = pl ? listFiles(pl, '.xlsx').length : 0
      const nOb = ob ? listFiles(ob, '.xlsx').length : 0
      out.company = pl && ob && nPl && nOb
        ? { ok: true, message: `Found ${nPl} price lists and ${nOb} old BOM files` }
        : { ok: false, message: `Needs 'price_lists' and 'Old Product Bom' folders with .xlsx files (found ${nPl} and ${nOb})` }
    }
  }
  return out
}

export async function runImport(db: DatabaseSync, exportsDir: string, companyDir: string, opts: { sample?: boolean, userId?: number | null } = {}): Promise<ImportResult> {
  const started = new Date().toISOString()
  const runId = Number(db.prepare(`INSERT INTO import_runs (started_at, status, exports_dir, company_dir, sample, triggered_by) VALUES (?, 'running', ?, ?, ?, ?)`)
    .run(started, opts.sample ? 'sample_data/exports' : exportsDir, opts.sample ? 'sample_data/company_files' : companyDir, opts.sample ? 1 : 0, opts.userId ?? null).lastInsertRowid)
  try {
    const sap = loadSap(exportsDir)
    const matcher = new SupplierMatcher(sap.vendors)
    const plDir = findSubfolder(companyDir, ['price_lists', 'Price Lists', 'price lists'])
    const obDir = findSubfolder(companyDir, ['Old Product Bom', 'old_product_bom', 'Old Product BOM'])
    if (!plDir || !obDir) throw new Error("The company folder must contain 'price_lists' and 'Old Product Bom'")
    const pl = await loadPriceLists(listFiles(plDir, '.xlsx'), sap, matcher)
    const ob = await loadOldBoms(listFiles(obDir, '.xlsx'), sap, matcher)
    const issues: Issue[] = [...sap.issues, ...pl.issues, ...ob.issues]
    for (const p of sap.products.keys()) {
      if (!ob.boms.has(p)) issues.push({ kind: 'missing_old_bom', severity: 'warning', message: `No Old Product Bom file for product ${p}; it cannot be compared with last year`, product: p })
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      for (const t of ['materials', 'vendors', 'fx_rates', 'products', 'costed_lines', 'price_conditions', 'price_list_entries', 'old_boms', 'old_bom_lines', 'old_bom_suppliers', 'import_issues']) db.exec(`DELETE FROM ${t}`)
      const insM = db.prepare('INSERT INTO materials VALUES (?,?,?,?,?,?,?,?)')
      for (const m of sap.materials.values()) insM.run(m.matnr, m.description, m.type, m.group, m.uom, m.source.file, m.source.sheet, m.source.row)
      const insV = db.prepare('INSERT INTO vendors VALUES (?,?,?,?,?,?,?,?)')
      for (const v of sap.vendors.values()) insV.run(v.lifnr, v.name, v.country, v.city, v.currency, v.source.file, v.source.sheet, v.source.row)
      const insF = db.prepare('INSERT OR REPLACE INTO fx_rates VALUES (?,?,?,?,?,?)')
      for (const f of sap.fx) insF.run(f.currency, f.validFrom, f.rate.toFixed(), f.source.file, f.source.sheet, f.source.row)
      const insP = db.prepare('INSERT INTO products VALUES (?,?,?,?,?)')
      const insL = db.prepare('INSERT OR REPLACE INTO costed_lines VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      for (const p of sap.products.values()) {
        insP.run(p.product, p.description, p.costingDate, p.sapTotal?.toFixed() ?? null, p.totalSource?.row ?? null)
        for (const l of p.lines) insL.run(p.product, l.itemNo, l.component, l.description, l.qty.toFixed(), l.uom, l.unitCost.toFixed(), l.value.toFixed(), l.currency, l.source.file, l.source.sheet, l.source.row)
      }
      const insC = db.prepare('INSERT INTO price_conditions (vendor, vendor_name, material, price, currency, per, uom, valid_from, valid_to, src_file, src_sheet, src_row) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      for (const c of sap.conditions) insC.run(c.vendor, c.vendorName, c.material, c.price.toFixed(), c.currency, c.per, c.uom, c.validFrom, c.validTo, c.source.file, c.source.sheet, c.source.row)
      const insE = db.prepare(`INSERT INTO price_list_entries (material, vendor, supplier_raw, supplier_name, currency, price, per, effective, remark, previous_price, pending, notes, src_file, src_sheet, src_row)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      for (const rows of pl.byMaterial.values()) {
        for (const e of rows) {
          insE.run(e.material, e.vendor, e.supplierRaw, e.supplierName, e.currency, e.price?.toFixed() ?? null, e.per, e.effective, e.remark,
            e.previousPrice?.toFixed() ?? null, e.pending ? 1 : 0, e.notes.length ? e.notes.join('; ') : null, e.source.file, e.source.sheet, e.source.row)
        }
      }
      const insOB = db.prepare('INSERT INTO old_boms VALUES (?,?,?,?,?,?)')
      const insOL = db.prepare('INSERT OR REPLACE INTO old_bom_lines VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      const insOS = db.prepare('INSERT INTO old_bom_suppliers VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      for (const b of ob.boms.values()) {
        insOB.run(b.product, b.description, b.costingDate, b.totalMaterial?.toFixed() ?? null, JSON.stringify(b.fx), b.file)
        for (const l of b.lines) {
          insOL.run(b.product, l.partNo, l.itemNo, l.description, l.qty.toFixed(), l.uom, l.unitCost.toFixed(), l.extCost.toFixed(), l.source.file, l.source.sheet, l.source.row)
          for (const s of l.suppliers) insOS.run(b.product, l.partNo, s.supplierName, s.vendor, s.currency, s.price.toFixed(), s.per, s.myrPerUnit.toFixed(), s.source.file, s.source.sheet, s.source.row)
        }
      }
      const insI = db.prepare('INSERT INTO import_issues (kind, severity, message, src_file, src_sheet, src_row, material, product, vendor) VALUES (?,?,?,?,?,?,?,?,?)')
      for (const i of issues) insI.run(i.kind, i.severity, i.message, i.source?.file ?? null, i.source?.sheet ?? null, i.source?.row ?? null, i.material ?? null, i.product ?? null, i.vendor ?? null)
      const counts = {
        materials: sap.materials.size, vendors: sap.vendors.size, fx_rates: sap.fx.length, products: sap.products.size,
        costed_lines: [...sap.products.values()].reduce((s, p) => s + p.lines.length, 0), price_conditions: sap.conditions.length,
        price_list_entries: [...pl.byMaterial.values()].reduce((s, r) => s + r.length, 0), old_boms: ob.boms.size, issues: issues.length,
      }
      db.prepare(`UPDATE import_runs SET finished_at = ?, status = 'ok', counts = ?, costing_date = ?, message = ? WHERE id = ?`)
        .run(new Date().toISOString(), JSON.stringify(counts), sap.costingDate, 'Imported', runId)
      db.exec('COMMIT')
      return { ok: true, runId, counts, message: 'Imported' }
    }
    catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  catch (e) {
    const message = (e as Error).message
    db.prepare(`UPDATE import_runs SET finished_at = ?, status = 'failed', message = ? WHERE id = ?`).run(new Date().toISOString(), message, runId)
    return { ok: false, runId, counts: {}, message }
  }
}
