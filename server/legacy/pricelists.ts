// Reader for the item manager's Excel price lists (one workbook per item, several hand-made layouts).
// Columns are found by header names. Supplier written once then left blank is filled down; prices
// typed as text ('CNY 3.74') are read; yellow rows mean "no reply yet"; remark words are kept exactly.
import { basename } from 'node:path'
import type Decimal from 'decimal.js'
import { cell, fillColour, lastCol, lastRow, openWorkbook } from './excel'
import type { SapData } from './sap'
import type { SupplierMatcher } from './suppliers'
import { type Issue, type SourceRef, CURRENCIES, checkFile, cleanText, excelDate, excelPrice, perUnits, srcLabel, UnsafeFile } from './util'

const ROLES: Record<string, string[]> = {
  date: ['date', 'eff. date', 'eff date', 'effective', 'effective date', 'valid from'],
  supplier: ['supplier', 'supplier name', 'vendor', 'vendor name'],
  currency: ['cur', 'ccy', 'curr', 'currency', 'crcy'],
  per: ['per', 'uom qty', 'price unit', 'per qty'],
  price: ['price', 'unit price', 'new price', 'after', 'net price'],
  previous: ['old price', 'before', 'previous price'],
  remark: ['why', 'supplier remarks', 'reason (supplier)', 'remarks', 'reason', 'remark'],
  received: ['recv', "date rec'd", 'received', 'date received'],
}
const PENDING_FILLS = new Set(['FFFFF2CC', '00FFF2CC', 'FFFFFF00', '00FFFF00', 'FFFFEB9C', '00FFEB9C'])

export interface PriceEntry {
  material: string
  vendor: string | null
  supplierRaw: string
  supplierName: string
  currency: string | null
  price: Decimal | null
  per: number
  effective: string | null
  remark: string | null
  previousPrice: Decimal | null
  pending: boolean
  notes: string[]
  source: SourceRef
}

const role = (v: unknown) => {
  const t = String(v ?? '').trim().toLowerCase()
  for (const [r, names] of Object.entries(ROLES)) if (names.includes(t)) return r
  return null
}

function sapPer(sap: SapData, vendor: string | null, material: string | null): number {
  let pers = sap.conditions.filter(c => c.material === material && (vendor === null || c.vendor === vendor)).map(c => c.per)
  if (!pers.length) pers = sap.conditions.filter(c => c.material === material).map(c => c.per)
  if (!pers.length) return 1
  const counts = new Map<number, number>()
  for (const p of pers) counts.set(p, (counts.get(p) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0]
}

export async function readPriceList(path: string, sap: SapData, matcher: SupplierMatcher): Promise<{ entries: PriceEntry[], issues: Issue[] }> {
  checkFile(path)
  const file = basename(path)
  const issues: Issue[] = []
  const entries: PriceEntry[] = []
  const wb = await openWorkbook(path)
  let material: string | null = /PriceList_0*(\d+)_/i.exec(file)?.[1] ?? null
  let found = false
  for (const ws of wb.worksheets) {
    if (ws.state !== 'visible') {
      issues.push({ kind: 'hidden_sheet', severity: 'info', message: `Hidden sheet '${ws.name}' was not read`, source: { file, sheet: ws.name, row: 1 }, material: material ?? undefined })
      continue
    }
    let headerRow = 0
    let cols: Record<string, number> = {}
    for (let r = 1; r <= Math.min(lastRow(ws), 15) && !headerRow; r++) {
      const found: Record<string, number> = {}
      for (let c = 1; c <= Math.min(lastCol(ws), 20); c++) {
        const ro = role(cell(ws, r, c))
        if (ro && !(ro in found)) found[ro] = c
      }
      if ('supplier' in found && 'price' in found && 'date' in found) { headerRow = r; cols = found }
    }
    if (!headerRow) continue
    found = true
    let sheetMat: string | null = null
    for (let r = 1; r < headerRow && !sheetMat; r++) {
      for (let c = 1; c <= Math.min(lastCol(ws), 12); c++) {
        const v = cell(ws, r, c)
        const m = v === null ? null : /^(?:Material\s+)?(\d{6,18})\b/.exec(String(v).trim())
        if (m) { sheetMat = m[1]!.replace(/^0+/, ''); break }
      }
    }
    if (!material) material = sheetMat
    else if (sheetMat && sheetMat !== material) {
      issues.push({ kind: 'material_mismatch', severity: 'error', message: `File name says material ${material} but the sheet says ${sheetMat}`, source: { file, sheet: ws.name, row: 1 }, material })
    }
    if (material && !sap.materials.has(material)) {
      issues.push({ kind: 'unknown_material', severity: 'warning', message: `Material ${material} is not in the SAP material master`, source: { file, sheet: ws.name, row: 1 }, material })
    }
    let lastSupplier: string | null = null
    const get = (r: number, ro: string) => (ro in cols ? cell(ws, r, cols[ro]!) : null)
    for (let r = headerRow + 1; r <= lastRow(ws); r++) {
      const src: SourceRef = { file, sheet: ws.name, row: r }
      let rawSup = cleanText(get(r, 'supplier'))
      const dateV = get(r, 'date')
      const priceV = get(r, 'price')
      const curV = cleanText(get(r, 'currency'))
      if (typeof dateV === 'string' && dateV.trim().startsWith('---')) continue // '--- 2025 ---'
      if (rawSup === null && dateV === null && priceV === null && curV === null) continue
      if (rawSup === null) rawSup = lastSupplier
      lastSupplier = rawSup
      if (rawSup === null) {
        issues.push({ kind: 'no_supplier', severity: 'warning', message: 'Row has a price but no supplier', source: src, material: material ?? undefined })
        continue
      }
      let pending = false
      for (let c = 1; c <= lastCol(ws); c++) if (PENDING_FILLS.has(fillColour(ws, r, c) ?? '')) { pending = true; break }
      const notes: string[] = []
      const d = excelDate(dateV)
      if (d.problem) issues.push({ kind: 'unreadable_date', severity: 'warning', message: d.problem, source: src, material: material ?? undefined })
      const p = excelPrice(priceV)
      if (p.problem) issues.push({ kind: 'unreadable_price', severity: 'error', message: p.problem, source: src, material: material ?? undefined })
      const prev = excelPrice(get(r, 'previous')).price
      const currency = ((curV ?? p.currency ?? '') as string).toUpperCase() || null
      if (p.currency && curV && p.currency !== curV.toUpperCase()) {
        issues.push({ kind: 'currency_conflict', severity: 'error', message: `Price typed as '${String(priceV)}' but the currency column says ${curV}`, source: src, material: material ?? undefined })
      }
      if (p.currency) {
        notes.push(`price was typed as text '${String(priceV)}'`)
        issues.push({ kind: 'price_typed_as_text', severity: 'info', message: `Price typed as text '${String(priceV)}'; read as ${p.price?.toFixed()}`, source: src, material: material ?? undefined })
      }
      if (currency && !CURRENCIES.has(currency)) issues.push({ kind: 'unknown_currency', severity: 'warning', message: `Unknown currency '${currency}'`, source: src, material: material ?? undefined })
      const vendor = matcher.match(rawSup)
      if (!vendor) {
        issues.push({ kind: 'unknown_supplier', severity: 'warning', message: `Supplier '${rawSup}' is not in the SAP vendor master (new or misspelt vendor)`, source: src, material: material ?? undefined })
      }
      const pu = perUnits(get(r, 'per'))
      if (pu.problem) issues.push({ kind: 'unreadable_per', severity: 'warning', message: pu.problem, source: src, material: material ?? undefined })
      let per = pu.per
      if (per === null) {
        per = sapPer(sap, vendor, material)
        if (per !== 1) notes.push(`price unit ${per} taken from the SAP info record (no 'per' column)`)
      }
      const remarkRaw = get(r, 'remark')
      const remark = cleanText(remarkRaw)
      if (typeof remarkRaw === 'string' && remarkRaw.trim().startsWith('=')) {
        issues.push({ kind: 'formula_text', severity: 'warning', message: 'Remark cell holds a formula; shown as text, not run', source: src, material: material ?? undefined })
      }
      if (p.price === null && !pending) { pending = true; notes.push('no price recorded') }
      if (pending) {
        issues.push({ kind: 'no_reply', severity: 'info', message: `${rawSup}: no price yet (yellow row or empty price${remark ? `, remark '${remark}'` : ''})`, source: src, material: material ?? undefined })
      }
      entries.push({
        material: material ?? '?', vendor, supplierRaw: rawSup, supplierName: matcher.name(vendor, rawSup), currency, price: p.price,
        per: per ?? 1, effective: d.date, remark, previousPrice: prev, pending, notes, source: src,
      })
    }
  }
  if (!found) issues.push({ kind: 'unrecognised_layout', severity: 'error', message: 'No sheet with Date / Supplier / Price columns was found', source: { file, sheet: '-', row: 0 }, material: material ?? undefined })
  checkPrevious(entries, issues)
  return { entries, issues }
}

function checkPrevious(entries: PriceEntry[], issues: Issue[]): void {
  const bySup = new Map<string, PriceEntry[]>()
  for (const e of entries) bySup.set(e.supplierName, [...(bySup.get(e.supplierName) ?? []), e])
  for (const rows of bySup.values()) {
    const sorted = rows.filter(e => e.effective).sort((a, b) => a.effective!.localeCompare(b.effective!))
    for (let i = 1; i < sorted.length; i++) {
      const before = sorted[i - 1]!, after = sorted[i]!
      if (after.previousPrice && before.price && after.previousPrice.minus(before.price).abs().gt('0.00005')) {
        issues.push({ kind: 'previous_price_conflict', severity: 'warning', message: `${after.supplierName}: 'old price' ${after.previousPrice.toFixed()} does not match the previous entry ${before.price.toFixed()} (${srcLabel(before.source)})`, source: after.source, material: after.material })
      }
    }
  }
}

export async function loadPriceLists(files: string[], sap: SapData, matcher: SupplierMatcher) {
  const byMaterial = new Map<string, PriceEntry[]>()
  const issues: Issue[] = []
  for (const path of files) {
    try {
      const r = await readPriceList(path, sap, matcher)
      issues.push(...r.issues)
      for (const e of r.entries) byMaterial.set(e.material, [...(byMaterial.get(e.material) ?? []), e])
    }
    catch (e) {
      const kind = e instanceof UnsafeFile ? 'file_rejected' : 'file_unreadable'
      issues.push({ kind, severity: 'error', message: e instanceof UnsafeFile ? e.message : `${basename(path)}: could not be read`, source: { file: basename(path), sheet: '-', row: 0 } })
    }
  }
  for (const rows of byMaterial.values()) {
    const seen = new Map<string, PriceEntry>()
    for (const e of rows) {
      if (!e.effective) continue
      const k = `${e.supplierName}|${e.effective}`
      const o = seen.get(k)
      if (o && o.price && e.price && !o.price.eq(e.price)) {
        issues.push({ kind: 'duplicate_conflict', severity: 'error', message: `${e.supplierName} has two prices for ${e.effective}: ${o.price.toFixed()} (${srcLabel(o.source)}) and ${e.price.toFixed()}`, source: e.source, material: e.material })
      }
      else if (!o) seen.set(k, e)
    }
  }
  return { byMaterial, issues }
}
