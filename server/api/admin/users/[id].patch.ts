// Disable / enable, unlock, or reset the password of an account.
import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireUser, hashPassword, passwordProblem, destroyUserSessions } from '../../../utils/auth'
import { getDb } from '../../../utils/db'
import { body } from '../../../utils/http'
import { userUpdateSchema } from '../../../utils/schemas'
import { audit } from '../../../utils/audit'

export default defineEventHandler(async (event) => {
  const admin = requireUser(event, ['admin'])
  const id = Number(getRouterParam(event, 'id'))
  const db = getDb()
  const u = db.prepare('SELECT id, email, role, disabled FROM users WHERE id = ?').get(id) as { id: number, email: string, role: string, disabled: number } | undefined
  if (!u) throw createError({ statusCode: 404, statusMessage: 'Account not found' })
  const ch = await body(event, userUpdateSchema)
  if (ch.disabled !== undefined) {
    if (id === admin.id && ch.disabled) throw createError({ statusCode: 400, statusMessage: 'You cannot disable your own account' })
    if (ch.disabled && u.role === 'admin') {
      const others = (db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0 AND id <> ?`).get(id) as { n: number }).n
      if (!others) throw createError({ statusCode: 400, statusMessage: 'Keep at least one active administrator' })
    }
    db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(ch.disabled ? 1 : 0, id)
    if (ch.disabled) destroyUserSessions(id)
    audit({ action: ch.disabled ? 'user.disable' : 'user.enable', entity: 'user', entityId: id, oldValue: { disabled: !!u.disabled }, newValue: { disabled: ch.disabled } }, event)
  }
  if (ch.unlock) {
    db.prepare('UPDATE users SET locked_until = NULL, failed_logins = 0 WHERE id = ?').run(id)
    audit({ action: 'user.unlock', entity: 'user', entityId: id }, event)
  }
  if (ch.resetPassword) {
    const problem = passwordProblem(ch.resetPassword, u.email)
    if (problem) throw createError({ statusCode: 400, statusMessage: problem })
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, locked_until = NULL, failed_logins = 0 WHERE id = ?').run(await hashPassword(ch.resetPassword), id)
    destroyUserSessions(id)
    audit({ action: 'user.password_reset', entity: 'user', entityId: id }, event)
  }
  return { ok: true }
})
