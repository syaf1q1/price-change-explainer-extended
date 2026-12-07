// Reader for last year's frozen 'Old Product Bom' costing workbooks.
// Each component spans several rows: the first has item, part, qty and the averaged unit cost (merged
// downwards), the rows below list one supplier each. The FX Rates sheet holds last year's rates.
import { basename } from 'node:path'
import Decimal from 'decimal.js'
import { cell, lastCol, lastRow, openWorkbook } from './excel'
import type { SapData } from './sap'
import type { SupplierMatcher } from './suppliers'
import { type Issue, type SourceRef, checkFile, cleanText, excelDate, excelPrice, perUnits, UnsafeFile } from './util'

const HEADERS: Record<string, string[]> = {
  item: ['item'], part: ['part no', 'part no.', 'material'], desc: ['part description', 'description'],
  qty: ['qty', 'quantity'], uom: ['uom'], supplier: ['supplier', 'vendor'], origin: ['origin'],
  currency: ['cur', 'ccy', 'currency'], price: ['price'], per: ['per'], myr: ['myr / unit', 'myr/unit'],
  unit_cost: ['unit cost (avg)', 'unit cost'], ext: ['ext. cost', 'ext cost', 'extended cost'],
}

export interface OldSupplier { supplierName: string, vendor: string | null, currency: string, price: Decimal, per: number, myrPerUnit: Decimal, source: SourceRef }
export interface OldLine { itemNo: string, partNo: string, description: string, qty: Decimal, uom: string, unitCost: Decimal, extCost: Decimal, suppliers: OldSupplier[], source: SourceRef }
export interface OldBom { product: string, description: string, costingDate: string | null, fx: Record<string, string>, lines: OldLine[], totalMaterial: Decimal | null, file: string }

const num = (v: unknown) => excelPrice(v).price

export async function readOldBom(path: string, sap: SapData, matcher: SupplierMatcher): Promise<{ bom: OldBom | null, issues: Issue[] }> {
  checkFile(path)
  const file = basename(path)
  const issues: Issue[] = []
  const wb = await openWorkbook(path)
  const ws = wb.worksheets[0]!
  let headerRow = 0
  let cols: Record<string, number> = {}
  for (let r = 1; r <= Math.min(lastRow(ws), 20) && !headerRow; r++) {
    const found: Record<string, number> = {}
    for (let c = 1; c <= Math.min(lastCol(ws), 25); c++) {
      const t = String(cell(ws, r, c) ?? '').trim().toLowerCase()
      for (const [ro, names] of Object.entries(HEADERS)) if (names.includes(t) && !(ro in found)) found[ro] = c
    }
    if (['part', 'qty', 'supplier', 'unit_cost'].every(k => k in found)) { headerRow = r; cols = found }
  }
  if (!headerRow) return { bom: null, issues: [{ kind: 'unrecognised_layout', severity: 'error', message: 'No costing table found', source: { file, sheet: ws.name, row: 0 } }] }

  let product: string | null = null
  let description = ''
  let costingDate: string | null = null
  for (let r = 1; r < headerRow; r++) {
    if (String(cell(ws, r, 1) ?? '').trim().toLowerCase() === 'product') {
      const vals: unknown[] = []
      for (let c = 2; c < 10; c++) { const v = cell(ws, r, c); if (v !== null) vals.push(v) }
      if (vals.length) { product = String(vals[0]).trim().replace(/^0+/, ''); description = vals[1] ? String(vals[1]).trim() : '' }
    }
    for (let c = 1; c < 12; c++) {
      const v = cell(ws, r, c)
      if (typeof v === 'string' && v.trim().toLowerCase().startsWith('costing date') && costingDate === null) costingDate = excelDate(cell(ws, r, c + 1)).date
    }
  }
  const fm = /_0*(\d{6,})_/.exec(file)
  if (!product && fm) product = fm[1]!
  else if (fm && product !== fm[1]) issues.push({ kind: 'product_mismatch', severity: 'error', message: `File name says product ${fm[1]}, sheet says ${product}`, source: { file, sheet: ws.name, row: 2 }, product: product ?? undefined })

  const fx: Record<string, string> = {}
  for (const sh of wb.worksheets.slice(1)) {
    if (!/fx|rate/i.test(sh.name)) continue
    for (let r = 1; r <= lastRow(sh); r++) {
      const a = cell(sh, r, 1)
      if (typeof a === 'string' && /^[A-Z]{3}$/.test(a.trim())) {
        const rate = num(cell(sh, r, 2))
        if (rate) fx[a.trim()] = rate.toFixed()
      }
    }
  }

  const lines: OldLine[] = []
  let current: OldLine | null = null
  let totalMaterial: Decimal | null = null
  const get = (r: number, ro: string) => (ro in cols ? cell(ws, r, cols[ro]!) : null)
  for (let r = headerRow + 1; r <= lastRow(ws); r++) {
    const a = cell(ws, r, 1)
    const part = get(r, 'part')
    const sup = cleanText(get(r, 'supplier'))
    const src: SourceRef = { file, sheet: ws.name, row: r }
    const label = String(a ?? '').trim()
    if (label && part === null && sup === null) {
      const low = label.toLowerCase()
      if (low.startsWith('total material')) totalMaterial = num(get(r, 'ext'))
      if (low.startsWith('sub-total') || low.startsWith('total')) current = null
      continue
    }
    if (part !== null) {
      const qty = num(get(r, 'qty'))
      const unit = num(get(r, 'unit_cost'))
      if (!qty || !unit) issues.push({ kind: 'unreadable_line', severity: 'error', message: 'Old BOM line without quantity or unit cost', source: src, product: product ?? undefined })
      current = {
        itemNo: label, partNo: String(part).trim().replace(/^0+/, ''), description: cleanText(get(r, 'desc')) ?? '', qty: qty ?? new Decimal(0),
        uom: cleanText(get(r, 'uom')) ?? '', unitCost: unit ?? new Decimal(0), extCost: num(get(r, 'ext')) ?? new Decimal(0), suppliers: [], source: src,
      }
      lines.push(current)
    }
    if (sup && current) {
      const price = num(get(r, 'price'))
      const myr = num(get(r, 'myr'))
      const vendor = matcher.match(sup)
      if (!vendor) issues.push({ kind: 'unknown_supplier', severity: 'warning', message: `Old BOM supplier '${sup}' is not in the SAP vendor master`, source: src, product: product ?? undefined, material: current.partNo })
      if (!price || !myr) {
        issues.push({ kind: 'unreadable_line', severity: 'warning', message: 'Supplier row without price', source: src, product: product ?? undefined, material: current.partNo })
        continue
      }
      current.suppliers.push({
        supplierName: matcher.name(vendor, sup), vendor, currency: (cleanText(get(r, 'currency')) ?? '').toUpperCase(),
        price, per: perUnits(get(r, 'per')).per ?? 1, myrPerUnit: myr, source: src,
      })
    }
  }
  const bom: OldBom = { product: product ?? '?', description, costingDate, fx, lines, totalMaterial, file }
  // re-check the frozen sheet's own arithmetic
  for (const l of lines) {
    if (l.suppliers.length) {
      const avg = l.suppliers.reduce((s, x) => s.plus(x.myrPerUnit), new Decimal(0)).div(l.suppliers.length)
      if (avg.minus(l.unitCost).abs().gt('0.0001')) issues.push({ kind: 'old_bom_arithmetic', severity: 'warning', message: `Unit cost ${l.unitCost.toFixed()} is not the average of its supplier prices (${avg.toFixed(5)})`, source: l.source, product: bom.product, material: l.partNo })
    }
  }
  if (totalMaterial) {
    const total = lines.reduce((s, l) => s.plus(l.extCost), new Decimal(0))
    if (total.minus(totalMaterial).abs().gt(new Decimal('0.001').times(Math.max(1, lines.length)))) {
      issues.push({ kind: 'old_bom_arithmetic', severity: 'warning', message: `Lines add up to ${total.toFixed()} but the sheet total is ${totalMaterial.toFixed()}`, product: bom.product })
    }
  }
  return { bom, issues }
}

export async function loadOldBoms(files: string[], sap: SapData, matcher: SupplierMatcher) {
  const out = new Map<string, OldBom>()
  const issues: Issue[] = []
  for (const path of files) {
    try {
      const r = await readOldBom(path, sap, matcher)
      issues.push(...r.issues)
      if (r.bom) {
        if (out.has(r.bom.product)) issues.push({ kind: 'duplicate_old_bom', severity: 'warning', message: `Two old BOM files for product ${r.bom.product}; the later one is used`, product: r.bom.product })
        out.set(r.bom.product, r.bom)
      }
    }
    catch (e) {
      issues.push({ kind: e instanceof UnsafeFile ? 'file_rejected' : 'file_unreadable', severity: 'error', message: e instanceof UnsafeFile ? e.message : `${basename(path)}: could not be read`, source: { file: basename(path), sheet: '-', row: 0 } })
    }
  }
  return { boms: out, issues }
}
