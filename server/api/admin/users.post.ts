// Create an account (PR-6). The administrator sets a first password; the user must change it at first sign-in.
import { createError, defineEventHandler, setResponseStatus } from 'h3'
import { requireUser, hashPassword, passwordProblem } from '../../utils/auth'
import { getDb, nowIso } from '../../utils/db'
import { body } from '../../utils/http'
import { createUserSchema } from '../../utils/schemas'
import { audit } from '../../utils/audit'

export default defineEventHandler(async (event) => {
  const admin = requireUser(event, ['admin'])
  const u = await body(event, createUserSchema)
  const db = getDb()
  if (u.role === 'supplier' && !db.prepare('SELECT 1 FROM vendors WHERE lifnr = ?').get(u.vendor ?? null)) throw createError({ statusCode: 400, statusMessage: 'This vendor is not in the SAP vendor master', data: { fields: { vendor: 'Choose a vendor from the list' } } })
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(u.email)) throw createError({ statusCode: 409, statusMessage: 'An account with this e-mail already exists', data: { fields: { email: 'Already used' } } })
  const problem = passwordProblem(u.password, u.email)
  if (problem) throw createError({ statusCode: 400, statusMessage: problem, data: { fields: { password: problem } } })
  const id = Number(db.prepare('INSERT INTO users (email, name, role, vendor, password_hash, must_change_password, created_at, created_by) VALUES (?,?,?,?,?,1,?,?)')
    .run(u.email, u.name, u.role, u.role === 'supplier' ? u.vendor! : null, await hashPassword(u.password), nowIso(), admin.id).lastInsertRowid)
  audit({ action: 'user.create', entity: 'user', entityId: id, newValue: { role: u.role, vendor: u.vendor ?? null } }, event)
  setResponseStatus(event, 201)
  return { id }
})
