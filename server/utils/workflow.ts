// Submission workflow (PR-8): pending -> approved | rejected (with the item manager's reason) | withdrawn.
// An approved price takes effect on its effective date (Malaysia time). Double submissions are refused
// (same idempotency key, or an open submission for the same item and date). A change of more than
// PRICE_CHANGE_FLAG_PCT from the latest price, or a currency/unit change, is flagged for the item manager.
import { createError, type H3Event } from 'h3'
import Decimal from 'decimal.js'
import { getDb, nowIso, todayMY, tx } from './db'
import { audit } from './audit'
import { settingNumber } from './config'
import { loadLegacy, baselineSuppliers, fxOn, type ApprovedPrice } from './costing'
import { checkSubmissionReason, movement } from './reasons'
import type { SessionUser } from './auth'

const D = (v: Decimal.Value) => new Decimal(v)

export interface SupplierItem { material: string, description: string, latest: { price: string, currency: string, per: number, effective: string | null, source: string } | null }

/** Items this supplier supplies: every item SAP has a price condition for from this vendor. */
export function supplierItems(vendor: string): SupplierItem[] {
  const db = getDb()
  const rows = db.prepare(`SELECT DISTINCT c.material, COALESCE(m.description, c.material) AS description
    FROM price_conditions c LEFT JOIN materials m ON m.matnr = c.material WHERE c.vendor = ? ORDER BY c.material`).all(vendor) as { material: string, description: string }[]
  return rows.map(r => ({ ...r, latest: latestPrice(vendor, r.material) }))
}

export function suppliesItem(vendor: string, material: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM price_conditions WHERE vendor = ? AND material = ? LIMIT 1').get(vendor, material)
}

/** Latest price: the newest approved submission, else the price SAP costs with today. */
export function latestPrice(vendor: string, material: string): SupplierItem['latest'] {
  const db = getDb()
  const sub = db.prepare(`SELECT id, price, currency, per, effective_date FROM submissions WHERE vendor = ? AND material = ? AND status = 'approved'
    ORDER BY effective_date DESC, id DESC LIMIT 1`).get(vendor, material) as { id: number, price: string, currency: string, per: number, effective_date: string } | undefined
  if (sub) return { price: sub.price, currency: sub.currency, per: sub.per, effective: sub.effective_date, source: `approved submission #${sub.id}` }
  const L = loadLegacy(db)
  if (!L) return null
  const s = baselineSuppliers(L, material).suppliers.find(x => x.vendor === vendor)
  if (s) return { price: s.price.toFixed(), currency: s.currency, per: s.per, effective: null, source: `SAP price on ${L.costingDate}` }
  const c = db.prepare('SELECT price, currency, per, valid_from FROM price_conditions WHERE vendor = ? AND material = ? ORDER BY valid_from DESC LIMIT 1').get(vendor, material) as { price: string, currency: string, per: number, valid_from: string } | undefined
  return c ? { price: c.price, currency: c.currency, per: c.per, effective: c.valid_from, source: 'SAP price condition' } : null
}

/** Percentage change of the MYR price per unit, so a currency or unit change compares fairly. */
function changePct(prev: NonNullable<SupplierItem['latest']>, price: string, currency: string, per: number, on: string): string | null {
  const L = loadLegacy(getDb())
  if (!L) return null
  const a = fxOn(L, prev.currency, on), b = fxOn(L, currency, on)
  if (!a || !b) return null
  const oldUnit = D(prev.price).div(prev.per).times(a.rate)
  const newUnit = D(price).div(per).times(b.rate)
  if (oldUnit.isZero()) return null
  return newUnit.minus(oldUnit).div(oldUnit).times(100).toDecimalPlaces(2).toFixed(2)
}

export interface NewSubmission { material: string, price: string, currency: string, per: number, effectiveDate: string, reasonCode: string, reason: string, idempotencyKey: string }

export function createSubmission(event: H3Event, user: SessionUser, s: NewSubmission) {
  const db = getDb()
  if (user.role !== 'supplier' || !user.vendor) throw createError({ statusCode: 403, statusMessage: 'Only supplier accounts submit prices' })
  const dup = db.prepare('SELECT id, submitted_by FROM submissions WHERE idempotency_key = ?').get(s.idempotencyKey) as { id: number, submitted_by: number } | undefined
  if (dup) {
    if (dup.submitted_by !== user.id) throw createError({ statusCode: 409, statusMessage: 'Reload the page and try again' })
    return { id: dup.id, duplicate: true }
  }
  if (!suppliesItem(user.vendor, s.material)) throw createError({ statusCode: 403, statusMessage: 'You do not supply this item' })
  const today = todayMY()
  if (s.effectiveDate < today) throw createError({ statusCode: 400, statusMessage: 'The effective date cannot be in the past', data: { fields: { effectiveDate: 'Choose today or a later date' } } })
  const max = new Date(Date.parse(today + 'T00:00:00Z') + 400 * 86400_000).toISOString().slice(0, 10)
  if (s.effectiveDate > max) throw createError({ statusCode: 400, statusMessage: 'The effective date is more than a year ahead', data: { fields: { effectiveDate: `Choose a date up to ${max}` } } })
  const prev = latestPrice(user.vendor, s.material)
  const pct = prev ? changePct(prev, s.price, s.currency, s.per, s.effectiveDate) : null
  const mv = prev ? movement(D(prev.price).div(prev.per).toFixed(), D(s.price).div(s.per).toFixed()) : null
  const check = checkSubmissionReason(s.reasonCode, s.reason, prev && prev.currency === s.currency ? mv : (pct === null ? null : Number(pct) > 0.05 ? 'up' : Number(pct) < -0.05 ? 'down' : 'flat'))
  const flags: string[] = []
  const limit = settingNumber('PRICE_CHANGE_FLAG_PCT')
  if (pct !== null && Math.abs(Number(pct)) > limit) flags.push(`Change of ${pct}% is above the ${limit}% limit`)
  if (prev && prev.currency !== s.currency) flags.push(`Currency changed from ${prev.currency} to ${s.currency}`)
  if (prev && prev.per !== s.per) flags.push(`Price unit changed from per ${prev.per} to per ${s.per}`)
  if (!prev) flags.push('No earlier price to compare with')
  if (check.quality !== 'ok') flags.push(`Reason check: ${check.note}`)
  try {
    return tx(db, () => {
      const id = Number(db.prepare(`INSERT INTO submissions (vendor, material, price, currency, per, effective_date, reason_code, reason, status, previous_price, previous_currency, previous_per, previous_source,
        change_pct, flagged, flag_note, reason_check, submitted_by, submitted_at, idempotency_key) VALUES (?,?,?,?,?,?,?,?,'pending',?,?,?,?,?,?,?,?,?,?,?)`).run(
        user.vendor, s.material, D(s.price).toFixed(), s.currency, s.per, s.effectiveDate, s.reasonCode, s.reason,
        prev?.price ?? null, prev?.currency ?? null, prev?.per ?? null, prev?.source ?? null, pct, flags.length ? 1 : 0, flags.join('; ') || null,
        JSON.stringify({ quality: check.quality, theme: check.themeLabel, note: check.note, codeMatches: check.codeMatches }), user.id, nowIso(), s.idempotencyKey).lastInsertRowid)
      audit({ action: 'submission.create', entity: 'submission', entityId: id, newValue: { vendor: user.vendor, material: s.material, price: s.price, currency: s.currency, per: s.per, effective: s.effectiveDate, flagged: flags.length > 0 }, reason: s.reason }, event)
      notifyRole('item_manager', `New price submission #${id}`, `Item ${s.material}: ${s.price} ${s.currency} per ${s.per} from ${s.effectiveDate}${flags.length ? ' (flagged)' : ''}.`)
      return { id, duplicate: false, flagged: flags }
    })
  }
  catch (e) {
    if (/UNIQUE constraint failed: submissions\.vendor/.test(String((e as Error).message))) {
      throw createError({ statusCode: 409, statusMessage: 'You already have a pending submission for this item and date. Withdraw it first or wait for the decision.' })
    }
    throw e
  }
}

export function decide(event: H3Event, user: SessionUser, id: number, decision: 'approve' | 'reject', note: string) {
  const db = getDb()
  return tx(db, () => {
    const s = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!s) throw createError({ statusCode: 404, statusMessage: 'Submission not found' })
    if (s.status !== 'pending') throw createError({ statusCode: 409, statusMessage: `This submission was already ${String(s.status)}` })
    if (s.submitted_by === user.id) throw createError({ statusCode: 403, statusMessage: 'You cannot decide on your own submission' })
    const status = decision === 'approve' ? 'approved' : 'rejected'
    db.prepare('UPDATE submissions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = \'pending\'').run(status, user.id, nowIso(), note || null, id)
    audit({ action: `submission.${status === 'approved' ? 'approve' : 'reject'}`, entity: 'submission', entityId: id, oldValue: { status: 'pending' }, newValue: { status }, reason: note || null }, event)
    if (status === 'approved') {
      audit({
        action: 'price.change', entity: 'supplier_price', entityId: `${String(s.vendor)}/${String(s.material)}`,
        oldValue: s.previous_price ? { price: s.previous_price, currency: s.previous_currency, per: s.previous_per, source: s.previous_source } : null,
        newValue: { price: s.price, currency: s.currency, per: s.per, effective: s.effective_date, submission: id }, reason: String(s.reason),
      }, event)
    }
    notifyUser(Number(s.submitted_by), `Submission #${id} ${status}`, status === 'approved'
      ? `Your price for item ${String(s.material)} (${String(s.price)} ${String(s.currency)}) is approved and takes effect on ${String(s.effective_date)}.`
      : `Your price for item ${String(s.material)} was rejected: ${note}`)
    return { id, status }
  })
}

export function withdraw(event: H3Event, user: SessionUser, id: number) {
  const db = getDb()
  const s = db.prepare('SELECT status, vendor FROM submissions WHERE id = ?').get(id) as { status: string, vendor: string } | undefined
  if (!s || s.vendor !== user.vendor) throw createError({ statusCode: 404, statusMessage: 'Submission not found' })
  if (s.status !== 'pending') throw createError({ statusCode: 409, statusMessage: 'Only a pending submission can be withdrawn' })
  db.prepare('UPDATE submissions SET status = \'withdrawn\', decided_at = ? WHERE id = ?').run(nowIso(), id)
  audit({ action: 'submission.withdraw', entity: 'submission', entityId: id, oldValue: { status: 'pending' }, newValue: { status: 'withdrawn' } }, event)
  return { id, status: 'withdrawn' }
}

export function approvedPrices(): ApprovedPrice[] {
  return getDb().prepare(`SELECT id, vendor, material, price, currency, per, effective_date, reason, reason_code, decided_at, submitted_at FROM submissions WHERE status = 'approved'`).all() as unknown as ApprovedPrice[]
}

export function submissionInfo(): Map<number, { supplierName: string, submittedAt: string, decidedAt: string | null, reason: string, reasonCode: string, previousPrice: string | null }> {
  const rows = getDb().prepare(`SELECT s.id, s.submitted_at, s.decided_at, s.reason, s.reason_code, s.previous_price, COALESCE(v.name, s.vendor) AS supplier
    FROM submissions s LEFT JOIN vendors v ON v.lifnr = s.vendor WHERE s.status = 'approved'`).all() as Record<string, string>[]
  return new Map(rows.map(r => [Number(r.id), { supplierName: r.supplier!, submittedAt: r.submitted_at!, decidedAt: r.decided_at ?? null, reason: r.reason!, reasonCode: r.reason_code!, previousPrice: r.previous_price ?? null }]))
}

// ----------------------------------------------------------------- notifications (simulated e-mail)
export function notifyUser(userId: number, subject: string, body: string): void {
  getDb().prepare('INSERT INTO outbox (created_at, to_user, subject, body) VALUES (?,?,?,?)').run(nowIso(), userId, subject, body)
}
export function notifyRole(role: string, subject: string, body: string): void {
  for (const u of getDb().prepare('SELECT id FROM users WHERE role = ? AND disabled = 0').all(role) as { id: number }[]) notifyUser(u.id, subject, body)
}

// ----------------------------------------------------------------- export for SAP (PR-9)
const sapNum = (s: string) => {
  const [i, f = ''] = D(s).toFixed().split('.')
  return `${i!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${f ? ',' + f : ''}`
}
const sapDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const cellSafe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/[;\r\n]+/g, ' ')

/** Approved prices as a semicolon file in SAP's own number and date format, for entry with ME12 / a mass upload. */
export function sapExport(event: H3Event, user: SessionUser, onlyNew: boolean): { file: string, csv: string, count: number } {
  const db = getDb()
  const rows = db.prepare(`SELECT s.*, COALESCE(v.name, s.vendor) AS vendor_name, COALESCE(m.description, s.material) AS material_desc, u.name AS approver
    FROM submissions s LEFT JOIN vendors v ON v.lifnr = s.vendor LEFT JOIN materials m ON m.matnr = s.material LEFT JOIN users u ON u.id = s.decided_by
    WHERE s.status = 'approved' ${onlyNew ? 'AND s.sap_exported_at IS NULL' : ''} ORDER BY s.effective_date, s.id`).all() as Record<string, string>[]
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)
  const file = `SAP_PRICE_UPDATE_${stamp}.csv`
  const lines = [
    'Approved supplier prices for entry in SAP (ME12 / info record PB00);;;;;;;;;;',
    `Created: ${sapDate(todayMY())} by the price submission system   Rows: ${rows.length};;;;;;;;;;`,
    ';;;;;;;;;;',
    'Vendor;Vendor name;Material;Material description;Net price;Crcy;Per;Valid from;Reason code;Reason;Submission',
  ]
  for (const r of rows) {
    lines.push([r.vendor!.padStart(10, '0'), cellSafe(r.vendor_name!), r.material!.padStart(18, '0'), cellSafe(r.material_desc!), sapNum(r.price!), r.currency, String(r.per), sapDate(r.effective_date!), r.reason_code, cellSafe(r.reason!), `#${r.id}`].join(';'))
  }
  if (rows.length) {
    tx(db, () => {
      const upd = db.prepare('UPDATE submissions SET sap_exported_at = COALESCE(sap_exported_at, ?), sap_export_file = COALESCE(sap_export_file, ?) WHERE id = ?')
      for (const r of rows) upd.run(nowIso(), file, Number(r.id))
      audit({ action: 'sap.export', entity: 'export', entityId: file, newValue: { rows: rows.length, submissions: rows.map(r => Number(r.id)) } }, event)
    })
  }
  void user
  return { file, csv: '﻿' + lines.join('\r\n') + '\r\n', count: rows.length }
}
