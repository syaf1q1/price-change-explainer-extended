// Readers for the SAP list exports (semicolon reports with repeated page headers, German number
// format, zero-padded codes, '*' subtotal lines) and the SE16 tab-separated table dumps.
// Columns are found by header name, so a re-ordered export still reads.
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import Decimal from 'decimal.js'
import { type Issue, type SourceRef, readTextLines, sapNumber, sapDate, invertedDate, stripZeros, OPEN_END } from './util'

export const SAP_FILES = {
  bom: 'SAP_EXPORT_BOM.csv',
  costed: 'SAP_EXPORT_COSTED_BOM.csv',
  conditions: 'SAP_EXPORT_PRICE_CONDITIONS.csv',
  mara: 'SE16_MARA.txt',
  lfa1: 'SE16_LFA1.txt',
  tcurr: 'SE16_TCURR.txt',
} as const

export interface Material { matnr: string, description: string, type: string, group: string, uom: string, source: SourceRef }
export interface Vendor { lifnr: string, name: string, country: string, city: string, currency: string, source: SourceRef }
export interface FxRate { currency: string, validFrom: string, rate: Decimal, source: SourceRef }
export interface CostedLine { product: string, productDesc: string, itemNo: string, component: string, description: string, qty: Decimal, uom: string, unitCost: Decimal, value: Decimal, currency: string, source: SourceRef }
export interface Product { product: string, description: string, costingDate: string | null, sapTotal: Decimal | null, totalSource: SourceRef | null, lines: CostedLine[] }
export interface Condition { vendor: string, vendorName: string, material: string, price: Decimal, currency: string, per: number, uom: string, validFrom: string, validTo: string, source: SourceRef }

export interface SapData {
  materials: Map<string, Material>
  vendors: Map<string, Vendor>
  fx: FxRate[]
  products: Map<string, Product>
  bom: Map<string, { itemNo: string, component: string }[]>
  conditions: Condition[]
  costingDate: string | null
  issues: Issue[]
}

function* reportRows(path: string, file: string, headerFirst: string) {
  let header: string[] | null = null
  const lines = readTextLines(path)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const cells = line.split(';').map(c => c.trim())
    if (!line.trim() || cells.every(c => !c)) continue
    if (cells[0] === headerFirst) { header = cells.map(c => c.toLowerCase()); continue }
    if (!header || /^-+$/.test(cells[0]!) || cells[0]!.startsWith('*')) continue
    if (!/^\d/.test(cells[0]!)) continue // repeated title lines: 'Plant: 1000', 'Run date ...'
    const rec: Record<string, string> = {}
    header.forEach((h, k) => { rec[h] = cells[k] ?? '' })
    yield { row: i + 1, rec, src: { file, sheet: 'csv', row: i + 1 } as SourceRef }
  }
}

function* se16Rows(path: string, file: string) {
  let header: string[] | null = null
  const lines = readTextLines(path)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!line.trim()) continue
    const parts = line.split('\t').map(p => p.trim())
    if (!header) {
      if (parts.length > 2 && parts.every(p => !p || /^[A-Z0-9_]+$/.test(p))) header = parts
      continue
    }
    if (parts.length < header.length) continue
    const rec: Record<string, string> = {}
    header.forEach((h, k) => { rec[h] = parts[k] ?? '' })
    yield { rec, src: { file, sheet: 'SE16', row: i + 1 } as SourceRef }
  }
}

export function missingSapFiles(folder: string): string[] {
  return Object.values(SAP_FILES).filter(f => !existsSync(join(folder, f)))
}

export function loadSap(folder: string): SapData {
  const missing = missingSapFiles(folder)
  if (missing.length) throw new Error('The SAP export folder is missing: ' + missing.join(', '))
  const data: SapData = { materials: new Map(), vendors: new Map(), fx: [], products: new Map(), bom: new Map(), conditions: [], costingDate: null, issues: [] }

  for (const { rec, src } of se16Rows(join(folder, SAP_FILES.mara), SAP_FILES.mara)) {
    const m = stripZeros(rec.MATNR ?? '')
    if (m) data.materials.set(m, { matnr: m, description: rec.MAKTX ?? '', type: rec.MTART ?? '', group: rec.MATKL ?? '', uom: rec.MEINS ?? '', source: src })
  }
  for (const { rec, src } of se16Rows(join(folder, SAP_FILES.lfa1), SAP_FILES.lfa1)) {
    const v = stripZeros(rec.LIFNR ?? '')
    if (v) data.vendors.set(v, { lifnr: v, name: rec.NAME1 ?? '', country: rec.LAND1 ?? '', city: rec.ORT01 ?? '', currency: rec.WAERS ?? '', source: src })
  }
  for (const { rec, src } of se16Rows(join(folder, SAP_FILES.tcurr), SAP_FILES.tcurr)) {
    if (rec.TCURR !== 'MYR') continue
    const valid = invertedDate(rec.GDATU ?? '')
    const rate = Number((rec.UKURS ?? '').replace(',', '.'))
    if (!valid || !Number.isFinite(rate)) {
      data.issues.push({ kind: 'unreadable_fx', severity: 'warning', message: `Exchange-rate line ${src.row} could not be read`, source: src })
      continue
    }
    const r = new Decimal((rec.UKURS ?? '').replace(',', '.')).times(rec.TFACT || 1).div(rec.FFACT || 1)
    data.fx.push({ currency: rec.FCURR!, validFrom: valid, rate: r, source: src })
  }

  const costedPath = join(folder, SAP_FILES.costed)
  const costedLines = readTextLines(costedPath)
  for (const l of costedLines.slice(0, 6)) {
    const m = /Costing date\s*:?\s*(\d{2}\.\d{2}\.\d{4})/.exec(l)
    if (m) { data.costingDate = sapDate(m[1]); break }
  }
  for (const { rec, src } of reportRows(costedPath, SAP_FILES.costed, 'Product')) {
    const product = stripZeros(rec.product ?? '')
    let p = data.products.get(product)
    if (!p) {
      p = { product, description: (rec['product description'] ?? '').trim(), costingDate: data.costingDate, sapTotal: null, totalSource: null, lines: [] }
      data.products.set(product, p)
    }
    p.lines.push({
      product, productDesc: p.description, itemNo: rec.item ?? '', component: stripZeros(rec.component ?? ''),
      description: (rec['component description'] ?? '').trim(), qty: sapNumber(rec.qty) ?? new Decimal(0), uom: rec.uom ?? '',
      unitCost: sapNumber(rec['unit cost']) ?? new Decimal(0), value: sapNumber(rec.value) ?? new Decimal(0), currency: rec.crcy ?? '', source: src,
    })
  }
  // reported subtotals: '*;;;;Material cost 000000000000200001:;;;;61,6005;MYR'
  costedLines.forEach((line, i) => {
    const m = /Material cost\s+0*(\d+):/.exec(line)
    if (m && line.startsWith('*')) {
      const nums = line.split(';').slice(5).map(c => sapNumber(c)).filter((x): x is Decimal => x !== null)
      const p = data.products.get(m[1]!)
      if (p && nums.length) { p.sapTotal = nums[nums.length - 1]!; p.totalSource = { file: SAP_FILES.costed, sheet: 'csv', row: i + 1 } }
    }
  })

  for (const { rec } of reportRows(join(folder, SAP_FILES.bom), SAP_FILES.bom, 'Product')) {
    const product = stripZeros(rec.product ?? '')
    const list = data.bom.get(product) ?? []
    list.push({ itemNo: rec.item ?? '', component: stripZeros(rec.component ?? '') })
    data.bom.set(product, list)
  }

  for (const { rec, src } of reportRows(join(folder, SAP_FILES.conditions), SAP_FILES.conditions, 'Vendor')) {
    const price = sapNumber(rec['net price'])
    const vf = sapDate(rec['valid from'])
    const vt = sapDate(rec['valid to']) ?? OPEN_END
    if (!price || !vf) {
      data.issues.push({ kind: 'unreadable_condition', severity: 'warning', message: `Price condition line ${src.row} could not be read`, source: src })
      continue
    }
    data.conditions.push({
      vendor: stripZeros(rec.vendor ?? ''), vendorName: (rec['vendor name'] ?? '').trim(), material: stripZeros(rec.material ?? ''),
      price, currency: rec.crcy ?? '', per: Number(sapNumber(rec.per ?? '1') ?? 1), uom: rec.uom ?? '', validFrom: vf, validTo: vt, source: src,
    })
  }
  crossCheck(data)
  return data
}

function crossCheck(data: SapData): void {
  for (const [product, lines] of data.bom) {
    const costed = new Set((data.products.get(product)?.lines ?? []).map(l => `${l.itemNo}|${l.component}`))
    const plain = new Set(lines.map(l => `${l.itemNo}|${l.component}`))
    for (const k of [...plain].filter(x => !costed.has(x)).concat([...costed].filter(x => !plain.has(x)))) {
      const [item, comp] = k.split('|')
      data.issues.push({ kind: 'bom_mismatch', severity: 'warning', message: `Item ${item} component ${comp} is in only one of the BOM and costed BOM exports`, product, material: comp })
    }
  }
  for (const p of data.products.values()) {
    const total = p.lines.reduce((s, l) => s.plus(l.value), new Decimal(0))
    if (p.sapTotal && total.minus(p.sapTotal).abs().gt(new Decimal('0.0005').times(Math.max(1, p.lines.length)))) {
      data.issues.push({ kind: 'total_mismatch', severity: 'warning', message: `Costed BOM lines add up to ${total.toFixed()} but the report total is ${p.sapTotal.toFixed()}`, source: p.totalSource ?? undefined, product: p.product })
    }
    for (const l of p.lines) {
      if (!data.materials.has(l.component)) {
        data.issues.push({ kind: 'unknown_material', severity: 'warning', message: `Component ${l.component} is not in the SAP material master`, source: l.source, material: l.component, product: p.product })
      }
    }
  }
  for (const c of data.conditions) {
    if (!data.vendors.has(c.vendor)) data.issues.push({ kind: 'unknown_vendor', severity: 'warning', message: `Vendor ${c.vendor} in the price conditions is not in the vendor master`, source: c.source, vendor: c.vendor, material: c.material })
  }
}

/** MYR per unit of currency on a date: latest TCURR rate with valid-from <= date. */
export function fxRate(fx: FxRate[], currency: string, on: string): FxRate | { currency: 'MYR', validFrom: string, rate: Decimal, source: null } | null {
  if (currency === 'MYR') return { currency: 'MYR', validFrom: '0001-01-01', rate: new Decimal(1), source: null }
  let best: FxRate | null = null
  for (const r of fx) if (r.currency === currency && r.validFrom <= on && (!best || r.validFrom > best.validFrom)) best = r
  return best
}
