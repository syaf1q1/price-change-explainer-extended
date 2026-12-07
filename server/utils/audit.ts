// Audit trail (PR-4): who, what, when, old and new value, reason.
// Records are append-only: database triggers reject UPDATE and DELETE, and each record carries the
// SHA-256 of the previous one, so a record removed or altered outside the application is detectable.
import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'
import { getDb, nowIso } from './db'

export interface AuditEntry {
  action: string
  entity?: string
  entityId?: string | number | null
  oldValue?: unknown
  newValue?: unknown
  reason?: string | null
  actorId?: number | null
  actorRole?: string | null
  requestId?: string | null
}

const json = (v: unknown) => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v))

export function audit(entry: AuditEntry, event?: H3Event): void {
  const db = getDb()
  const user = event?.context.user as { id: number, role: string } | undefined
  const row = {
    ts: nowIso(),
    actor_id: entry.actorId ?? user?.id ?? null,
    actor_role: entry.actorRole ?? user?.role ?? null,
    action: entry.action,
    entity: entry.entity ?? null,
    entity_id: entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId),
    old_value: json(entry.oldValue),
    new_value: json(entry.newValue),
    reason: entry.reason ?? null,
    request_id: entry.requestId ?? (event?.context.requestId as string | undefined) ?? null,
  }
  const prev = (db.prepare('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1').get() as { hash: string } | undefined)?.hash ?? 'GENESIS'
  const hash = createHash('sha256').update(prev + JSON.stringify(row)).digest('hex')
  db.prepare(`INSERT INTO audit_log (ts, actor_id, actor_role, action, entity, entity_id, old_value, new_value, reason, request_id, prev_hash, hash)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(row.ts, row.actor_id, row.actor_role, row.action, row.entity, row.entity_id,
    row.old_value, row.new_value, row.reason, row.request_id, prev, hash)
}

/** Recompute the hash chain; returns the first broken record id, or null when intact. */
export function verifyAuditChain(): { ok: boolean, brokenAt: number | null, count: number } {
  const rows = getDb().prepare('SELECT * FROM audit_log ORDER BY id').all() as Record<string, unknown>[]
  let prev = 'GENESIS'
  for (const r of rows) {
    const row = {
      ts: r.ts, actor_id: r.actor_id, actor_role: r.actor_role, action: r.action, entity: r.entity, entity_id: r.entity_id,
      old_value: r.old_value, new_value: r.new_value, reason: r.reason, request_id: r.request_id,
    }
    const h = createHash('sha256').update(prev + JSON.stringify(row)).digest('hex')
    if (r.prev_hash !== prev || r.hash !== h) return { ok: false, brokenAt: r.id as number, count: rows.length }
    prev = h
  }
  return { ok: true, brokenAt: null, count: rows.length }
}
