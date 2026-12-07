// Simulated e-mail: messages for the signed-in user (the outbox).
import { defineEventHandler } from 'h3'
import { requireUser } from '../utils/auth'
import { getDb } from '../utils/db'

export default defineEventHandler((event) => {
  const u = requireUser(event)
  return { messages: getDb().prepare('SELECT id, created_at, subject, body, read_at FROM outbox WHERE to_user = ? ORDER BY id DESC LIMIT 50').all(u.id) }
})
