// The system's own database (PR-3): one SQLite file in the data folder (a Docker volume, or
// %APPDATA% for the installed copy). Never the legacy SAP database.
import { DatabaseSync } from 'node:sqlite'
import { dirname } from 'node:path'
import { mkdirSync } from 'node:fs'
import { MIGRATIONS } from '../database/migrations'
import { databasePath } from './config'

let db: DatabaseSync | null = null

export function getDb(): DatabaseSync {
  if (db) return db
  const path = databasePath()
  mkdirSync(dirname(path), { recursive: true })
  db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;')
  migrate(db)
  return db
}

export function closeDb(): void {
  if (db) {
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)') }
    catch { /* closing anyway */ }
    db.close()
    db = null
  }
}

export function migrate(d: DatabaseSync): number[] {
  d.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  const done = new Set((d.prepare('SELECT id FROM schema_migrations').all() as { id: number }[]).map(r => r.id))
  const applied: number[] = []
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue
    tx(d, () => {
      d.exec(m.sql)
      d.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, new Date().toISOString())
    })
    applied.push(m.id)
  }
  return applied
}

/** Run fn in one transaction (nested calls join the outer one). */
let depth = 0
export function tx<T>(d: DatabaseSync, fn: () => T): T {
  if (depth > 0) return fn()
  d.exec('BEGIN IMMEDIATE')
  depth++
  try {
    const out = fn()
    d.exec('COMMIT')
    return out
  }
  catch (e) {
    d.exec('ROLLBACK')
    throw e
  }
  finally {
    depth--
  }
}

export function dbHealthy(): { ok: boolean, error?: string } {
  try {
    const r = getDb().prepare('SELECT 1 AS one').get() as { one: number }
    return { ok: r.one === 1 }
  }
  catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export const nowIso = () => new Date().toISOString()

/** Today's date in Malaysia (the business time zone), 'YYYY-MM-DD'. */
export function todayMY(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
