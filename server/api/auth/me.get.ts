import { defineEventHandler } from 'h3'
import type { SessionUser } from '../../utils/auth'
import { getDb } from '../../utils/db'

export default defineEventHandler((event) => {
  const u = event.context.user as SessionUser | undefined
  const admins = (getDb().prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin'`).get() as { n: number }).n
  if (!u) return { user: null, setupNeeded: admins === 0 }
  const unread = (getDb().prepare('SELECT COUNT(*) AS n FROM outbox WHERE to_user = ? AND read_at IS NULL').get(u.id) as { n: number }).n
  return { user: { id: u.id, name: u.name, email: u.email, role: u.role, vendor: u.vendor, vendorName: u.vendorName, mustChangePassword: u.mustChangePassword }, unread, setupNeeded: false }
})
