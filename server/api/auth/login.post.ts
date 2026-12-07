// Sign in (PR-6): rate limited per address and per account; locks the account after repeated failures.
import { createError, defineEventHandler, setResponseHeader } from 'h3'
import { getDb, nowIso } from '../../utils/db'
import { body, clientIp } from '../../utils/http'
import { loginSchema } from '../../utils/schemas'
import { createSession, dummyVerify, verifyPassword } from '../../utils/auth'
import { hit } from '../../utils/ratelimit'
import { audit } from '../../utils/audit'
import { settingNumber } from '../../utils/config'

const GENERIC = 'E-mail or password is not correct'

export default defineEventHandler(async (event) => {
  const ip = clientIp(event)
  const wait = hit(`login-ip:${ip}`, settingNumber('LOGIN_RATE_PER_MINUTE'), 60_000)
  if (wait) {
    setResponseHeader(event, 'Retry-After', wait)
    throw createError({ statusCode: 429, statusMessage: `Too many sign-in attempts. Try again in ${wait} seconds.` })
  }
  const { email, password } = await body(event, loginSchema)
  const db = getDb()
  const u = db.prepare('SELECT id, role, password_hash, disabled, failed_logins, locked_until FROM users WHERE email = ?').get(email) as Record<string, unknown> | undefined
  if (!u) {
    await dummyVerify(password)
    audit({ action: 'login.failed', entity: 'user', reason: 'unknown account' }, event)
    throw createError({ statusCode: 401, statusMessage: GENERIC })
  }
  const id = Number(u.id)
  if (u.locked_until && String(u.locked_until) > nowIso()) {
    audit({ action: 'login.blocked', entity: 'user', entityId: id, actorId: id, reason: 'account locked' }, event)
    throw createError({ statusCode: 423, statusMessage: 'This account is locked after too many failed sign-ins. Try again later or ask the administrator.' })
  }
  const ok = await verifyPassword(password, String(u.password_hash))
  if (!ok || u.disabled) {
    const failures = Number(u.failed_logins) + 1
    const max = settingNumber('LOGIN_MAX_FAILURES')
    const lock = failures >= max ? new Date(Date.now() + settingNumber('LOGIN_LOCK_MINUTES') * 60_000).toISOString() : null
    db.prepare('UPDATE users SET failed_logins = ?, locked_until = COALESCE(?, locked_until) WHERE id = ?').run(lock ? 0 : failures, lock, id)
    audit({ action: lock ? 'account.locked' : 'login.failed', entity: 'user', entityId: id, actorId: id, reason: u.disabled ? 'account disabled' : 'wrong password' }, event)
    throw createError({ statusCode: 401, statusMessage: u.disabled ? 'This account is disabled. Ask the administrator.' : GENERIC })
  }
  db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?').run(nowIso(), id)
  createSession(event, id)
  audit({ action: 'login', entity: 'user', entityId: id, actorId: id, actorRole: String(u.role) }, event)
  return { ok: true, role: u.role }
})
