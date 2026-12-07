import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { getDb } from '../../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['admin'])
  const db = getDb()
  return {
    users: db.prepare(`SELECT u.id, u.email, u.name, u.role, u.vendor, v.name AS vendor_name, u.disabled, u.locked_until, u.failed_logins, u.created_at, u.last_login_at, u.must_change_password
      FROM users u LEFT JOIN vendors v ON v.lifnr = u.vendor ORDER BY u.role, u.name`).all(),
    vendors: db.prepare('SELECT lifnr, name, country FROM vendors ORDER BY name').all(),
  }
})
