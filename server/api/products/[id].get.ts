import { createError, defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requireUser } from '../../utils/auth'
import { productReport } from '../../utils/reports'
import { getDb } from '../../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['procurement', 'item_manager', 'admin'])
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d{1,18}$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad product number' })
  const q = String(getQuery(event).asOf ?? '')
  const rep = productReport(id, /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : undefined)
  const materials = rep.items.map(i => i.material)
  const pending = materials.length
    ? getDb().prepare(`SELECT s.id, s.material, COALESCE(v.name, s.vendor) AS vendor_name, s.price, s.currency, s.per, s.effective_date, s.flagged
        FROM submissions s LEFT JOIN vendors v ON v.lifnr = s.vendor WHERE s.status = 'pending' AND s.material IN (${materials.map(() => '?').join(',')})`).all(...materials)
    : []
  return { report: rep, pending }
})
