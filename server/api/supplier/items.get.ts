// A supplier sees only the items it supplies, with its own latest price (PR-7).
import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { supplierItems } from '../../utils/workflow'
import { REASON_CODES } from '../../utils/reasons'
import { todayMY } from '../../utils/db'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier'])
  return { vendor: user.vendor, vendorName: user.vendorName, today: todayMY(), items: supplierItems(user.vendor!), reasonCodes: Object.entries(REASON_CODES).map(([code, v]) => ({ code, label: v.label })) }
})
