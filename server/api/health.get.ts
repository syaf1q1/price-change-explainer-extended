// PR-2: state of the app and its database. No personal data, no secrets.
import { defineEventHandler, setResponseStatus } from 'h3'
import { dbHealthy, getDb } from '../utils/db'
import { setting } from '../utils/config'

const started = new Date().toISOString()

export default defineEventHandler((event) => {
  const db = dbHealthy()
  let lastImport: unknown = null
  let schema = 0
  if (db.ok) {
    lastImport = getDb().prepare(`SELECT id, status, finished_at, costing_date FROM import_runs ORDER BY id DESC LIMIT 1`).get() ?? null
    schema = (getDb().prepare('SELECT MAX(id) AS v FROM schema_migrations').get() as { v: number }).v
  }
  const ok = db.ok
  if (!ok) setResponseStatus(event, 503)
  return {
    status: ok ? 'ok' : 'degraded', version: '1.0.0', startedAt: started, mode: setting('APP_MODE'),
    database: { ok: db.ok, schemaVersion: schema, error: db.ok ? undefined : 'database not reachable' },
    legacyImport: lastImport, ai: { configured: !!setting('LLM_API_KEY'), model: setting('LLM_MODEL') },
  }
})
