// Read-only view of the audit trail (PR-4). There is no route that edits or deletes it.
import { defineEventHandler, getQuery } from 'h3'
import { requireUser } from '../utils/auth'
import { getDb } from '../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['admin', 'item_manager'])
  const q = getQuery(event)
  const before = Number(q.before) || 2 ** 31
  const action = typeof q.action === 'string' && /^[a-z_.]{1,40}$/.test(q.action) ? q.action : null
  const rows = getDb().prepare(`SELECT a.id, a.ts, a.actor_id, u.name AS actor_name, a.actor_role, a.action, a.entity, a.entity_id, a.old_value, a.new_value, a.reason, a.request_id
    FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id WHERE a.id < ? ${action ? 'AND a.action LIKE ?' : ''} ORDER BY a.id DESC LIMIT 200`)
    .all(...(action ? [before, action + '%'] : [before]))
  return { entries: rows }
})
