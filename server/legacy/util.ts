// Parsing helpers for the legacy SAP exports and the company's Excel files.
// Every value keeps its source (file, sheet, row) so each figure can be traced.
import { readFileSync, statSync, readdirSync, openSync, readSync, closeSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import Decimal from 'decimal.js'

export interface SourceRef { file: string, sheet: string, row: number }
export const srcLabel = (s: SourceRef) => `${s.file} / ${s.sheet} / row ${s.row}`

export interface Issue {
  kind: string
  severity: 'error' | 'warning' | 'info'
  message: string
  source?: SourceRef
  material?: string
  product?: string
  vendor?: string
}

export const CURRENCIES = new Set(['MYR', 'USD', 'EUR', 'CNY', 'SGD', 'JPY', 'THB', 'TWD', 'KRW', 'VND', 'GBP'])
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
export const OPEN_END = '9999-12-31'

export const stripZeros = (code: string) => {
  const c = (code ?? '').trim()
  return c.replace(/^0+/, '') || c
}

/** SAP list number: '1.000' = 1000, '0,52' = 0.52, '3,45-' = -3.45. */
export function sapNumber(text: string | undefined | null): Decimal | null {
  if (text === undefined || text === null) return null
  let s = String(text).trim()
  if (!s) return null
  const neg = s.endsWith('-')
  s = s.replace(/-+$/, '').replace(/\./g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const d = new Decimal(s)
  return neg ? d.neg() : d
}

const iso = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** 'dd.mm.yyyy' -> 'YYYY-MM-DD'; 31.12.9999 is the open end. */
export function sapDate(text: string | undefined | null): string | null {
  const s = (text ?? '').trim()
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s)
  if (!m) return null
  if (Number(m[3]) >= 9999) return OPEN_END
  return iso(Number(m[3]), Number(m[2]), Number(m[1]))
}

/** SAP TCURR stores dates inverted: 99999999 - yyyymmdd. */
export function invertedDate(gdatu: string): string | null {
  const n = Number(String(gdatu).trim())
  if (!Number.isInteger(n)) return null
  const real = String(99999999 - n)
  if (!/^\d{8}$/.test(real)) return null
  return iso(Number(real.slice(0, 4)), Number(real.slice(4, 6)), Number(real.slice(6, 8)))
}

/** Mixed date styles in the price lists: real Excel dates, dd/mm/yyyy, dd-Mon-yy, yyyy-mm-dd. */
export function excelDate(v: unknown): { date: string | null, problem: string | null } {
  if (v === null || v === undefined || v === '') return { date: null, problem: null }
  if (v instanceof Date) return { date: iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate()), problem: null }
  const s = String(v).trim()
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s)
  if (m) {
    let y = Number(m[3]); if (y < 100) y += 2000
    const d = iso(y, Number(m[2]), Number(m[1]))
    return d ? { date: d, problem: null } : { date: null, problem: `invalid date '${s}'` }
  }
  m = /^(\d{1,2})[- ]([A-Za-z]{3})[- ](\d{2,4})$/.exec(s)
  if (m && MONTHS[m[2]!.toLowerCase()]) {
    let y = Number(m[3]); if (y < 100) y += 2000
    return { date: iso(y, MONTHS[m[2]!.toLowerCase()]!, Number(m[1])), problem: null }
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return { date: iso(Number(m[1]), Number(m[2]), Number(m[3])), problem: null }
  return { date: null, problem: `unreadable date '${s.slice(0, 40)}'` }
}

/** A price cell: plain number or text such as 'CNY 3.74'. Formulas are never evaluated. */
export function excelPrice(v: unknown): { price: Decimal | null, currency: string | null, problem: string | null } {
  if (v === null || v === undefined || v === '') return { price: null, currency: null, problem: null }
  if (typeof v === 'number') return { price: new Decimal(String(v)), currency: null, problem: null }
  if (typeof v === 'boolean' || v instanceof Date) return { price: null, currency: null, problem: `unexpected value '${String(v)}'` }
  const s = String(v).trim()
  if (s.startsWith('=')) return { price: null, currency: null, problem: `formula not evaluated '${s.slice(0, 40)}'` }
  const m = /^([A-Za-z]{3})?\s*(\d+(?:[.,]\d+)?)\s*([A-Za-z]{3})?$/.exec(s)
  if (m) {
    const cur = (m[1] || m[3] || '').toUpperCase() || null
    return { price: new Decimal(m[2]!.replace(',', '.')), currency: cur, problem: null }
  }
  return { price: null, currency: null, problem: `unreadable price '${s.slice(0, 40)}'` }
}

/** Price unit: 1, 100 or 1000 ('pc' = 1). */
export function perUnits(v: unknown): { per: number | null, problem: string | null } {
  if (v === null || v === undefined || v === '') return { per: null, problem: null }
  if (typeof v === 'number') return { per: Math.trunc(v), problem: null }
  const s = String(v).trim().toLowerCase()
  if (['pc', 'pcs', 'ea', '1 ea'].includes(s)) return { per: 1, problem: null }
  const digits = s.replace(/[.,]/g, '')
  if (/^\d+$/.test(digits)) return { per: Number(digits), problem: null }
  return { per: null, problem: `unreadable price unit '${String(v)}'` }
}

export function cleanText(v: unknown): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).replace(/\s+/g, ' ').trim()
  return s || null
}

// ------------------------------------------------------------------ file safety
export const MAX_FILE_BYTES = 10 * 1024 * 1024
const ALLOWED = new Set(['.csv', '.txt', '.xlsx'])

export class UnsafeFile extends Error {}

/** Allowed type and size; .xlsx must be a real zip without macros. Files are only read, never changed. */
export function checkFile(path: string): void {
  const ext = extname(path).toLowerCase()
  if (!ALLOWED.has(ext)) throw new UnsafeFile(`${basename(path)}: file type ${ext} is not accepted`)
  const size = statSync(path).size
  if (size > MAX_FILE_BYTES) throw new UnsafeFile(`${basename(path)}: larger than 10 MB`)
  if (ext === '.xlsx') {
    const fd = openSync(path, 'r')
    const head = Buffer.alloc(4)
    readSync(fd, head, 0, 4, 0)
    closeSync(fd)
    if (head.toString('binary') !== 'PK\u0003\u0004') throw new UnsafeFile(`${basename(path)}: not a real .xlsx file`)
    const body = readFileSync(path)
    if (body.includes('vbaProject')) throw new UnsafeFile(`${basename(path)}: contains macros`)
  }
}

export function listFiles(folder: string, ext: string): string[] {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter(e => e.isFile() && e.name.toLowerCase().endsWith(ext) && !e.name.startsWith('~$'))
      .map(e => join(folder, e.name))
      .sort()
  }
  catch {
    return []
  }
}

export function readTextLines(path: string): string[] {
  checkFile(path)
  const buf = readFileSync(path)
  let text = buf.toString('utf8')
  if (text.includes('\uFFFD')) text = buf.toString('latin1')
  return text.replace(/^\uFEFF/, '').split(/\r?\n/)
}
