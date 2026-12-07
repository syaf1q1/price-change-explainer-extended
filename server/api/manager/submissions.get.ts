// Item manager's queue: pending first (flagged on top), then recent decisions.
import { defineEventHandler, getQuery } from 'h3'
import { requireUser } from '../../utils/auth'
import { getDb } from '../../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['item_manager', 'admin'])
  const q = getQuery(event)
  const status = ['pending', 'approved', 'rejected', 'withdrawn', 'all'].includes(String(q.status)) ? String(q.status) : 'pending'
  const rows = getDb().prepare(`SELECT s.*, COALESCE(v.name, s.vendor) AS vendor_name, COALESCE(m.description, s.material) AS description,
      u.name AS submitted_by_name, d.name AS decided_by_name, (v.lifnr IS NULL) AS vendor_unknown, (m.matnr IS NULL) AS material_unknown
    FROM submissions s LEFT JOIN vendors v ON v.lifnr = s.vendor LEFT JOIN materials m ON m.matnr = s.material
    LEFT JOIN users u ON u.id = s.submitted_by LEFT JOIN users d ON d.id = s.decided_by
    ${status === 'all' ? '' : 'WHERE s.status = ?'} ORDER BY ${status === 'pending' ? 's.flagged DESC, s.submitted_at' : 's.decided_at DESC, s.id DESC'} LIMIT 500`)
    .all(...(status === 'all' ? [] : [status])) as Record<string, unknown>[]
  const counts = getDb().prepare('SELECT status, COUNT(*) AS n FROM submissions GROUP BY status').all()
  return { status, counts, submissions: rows.map(r => ({ ...r, reason_check: r.reason_check ? JSON.parse(String(r.reason_check)) : null, idempotency_key: undefined })) }
})
