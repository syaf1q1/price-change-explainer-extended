// Submission history of the signed-in supplier only. Nothing is overwritten: every submission stays.
import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { getDb } from '../../utils/db'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier'])
  const rows = getDb().prepare(`SELECT s.id, s.material, COALESCE(m.description, s.material) AS description, s.price, s.currency, s.per, s.effective_date,
      s.reason_code, s.reason, s.status, s.submitted_at, s.decided_at, s.decision_note, s.previous_price, s.previous_currency, s.previous_per, s.change_pct
    FROM submissions s LEFT JOIN materials m ON m.matnr = s.material WHERE s.vendor = ? ORDER BY s.submitted_at DESC, s.id DESC`).all(user.vendor)
  return { submissions: rows }
})
