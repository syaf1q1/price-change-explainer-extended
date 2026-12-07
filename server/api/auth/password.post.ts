import { createError, defineEventHandler } from 'h3'
import { getDb } from '../../utils/db'
import { body } from '../../utils/http'
import { changePasswordSchema } from '../../utils/schemas'
import { hashPassword, passwordProblem, requireUser, verifyPassword, destroyUserSessions, createSession } from '../../utils/auth'
import { audit } from '../../utils/audit'

export default defineEventHandler(async (event) => {
  const user = requireUser(event)
  const { current, next } = await body(event, changePasswordSchema)
  const row = getDb().prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as { password_hash: string }
  if (!(await verifyPassword(current, row.password_hash))) throw createError({ statusCode: 400, statusMessage: 'The current password is not correct', data: { fields: { current: 'Not correct' } } })
  const problem = passwordProblem(next, user.email)
  if (problem) throw createError({ statusCode: 400, statusMessage: problem, data: { fields: { next: problem } } })
  getDb().prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(await hashPassword(next), user.id)
  destroyUserSessions(user.id)
  createSession(event, user.id)
  audit({ action: 'password.change', entity: 'user', entityId: user.id }, event)
  return { ok: true }
})
