// Match supplier names typed in Excel ('Ho Chi', 'Maju Trading') to the SAP vendor master.
// A name that matches no vendor, or more than one, stays unmatched and is flagged, never guessed (PR-9).
import type { Vendor } from './sap'

const SUFFIXES = ['SDN BHD', 'SDN. BHD.', 'BHD', 'CO LTD', 'CO., LTD.', 'CO. LTD', 'LTD', 'GMBH', 'INC', 'JSC', 'PLC', 'LLC', 'CORP', 'COMPANY']
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function tokens(name: string): string[] {
  let s = name.toUpperCase()
  for (const suf of SUFFIXES) s = s.replace(new RegExp(`\\b${esc(suf)}\\b\\.?`, 'g'), ' ')
  return s.replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
}

export class SupplierMatcher {
  private tok = new Map<string, string[]>()
  private cache = new Map<string, string | null>()
  constructor(private vendors: Map<string, Vendor>) {
    for (const v of vendors.values()) this.tok.set(v.lifnr, tokens(v.name))
  }

  match(raw: string | null): string | null {
    if (!raw) return null
    const key = raw.trim().toUpperCase()
    if (this.cache.has(key)) return this.cache.get(key)!
    const t = tokens(raw)
    let hits: string[] = []
    if (t.length) {
      for (const [lifnr, vt] of this.tok) {
        if (vt.join(' ') === t.join(' ')) { hits = [lifnr]; break }
        const n = Math.min(t.length, vt.length)
        const lead = vt.slice(0, n).join(' ') === t.slice(0, n).join(' ')
        if (lead && (n >= 2 || t[0]!.length >= 5) && t.length <= vt.length) hits.push(lifnr)
      }
    }
    const result = hits.length === 1 ? hits[0]! : null
    this.cache.set(key, result)
    return result
  }

  name(lifnr: string | null, raw: string): string {
    if (lifnr && this.vendors.has(lifnr)) return this.vendors.get(lifnr)!.name
    return raw.replace(/\s+/g, ' ').trim().toUpperCase()
  }
}
