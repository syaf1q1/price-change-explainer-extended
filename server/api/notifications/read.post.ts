import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { getDb, nowIso } from '../../utils/db'

export default defineEventHandler((event) => {
  const u = requireUser(event)
  getDb().prepare('UPDATE outbox SET read_at = ? WHERE to_user = ? AND read_at IS NULL').run(nowIso(), u.id)
  return { ok: true }
})
