// Where the database lives, decided the same way as the app (server/utils/config.ts):
// DATABASE_PATH, else DATA_DIR/app.db, else %APPDATA%\PriceChangeExplainerExtended (installed copy), else ./.data.
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'

export function dataDir() {
  if (process.env.DATA_DIR) return resolve(process.env.DATA_DIR)
  if (process.env.APP_MODE === 'desktop') return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'PriceChangeExplainerExtended')
  return resolve('.data')
}
export const databasePath = () => (process.env.DATABASE_PATH ? resolve(process.env.DATABASE_PATH) : join(dataDir(), 'app.db'))
export const backupDir = () => join(dataDir(), 'backups')
export const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)

/** Integrity and row counts of a database file, used to prove a backup or restore is good. */
export async function inspect(path) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check
    const count = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
    const tables = ['users', 'submissions', 'audit_log', 'materials', 'price_conditions', 'import_runs']
    const counts = Object.fromEntries(tables.map(t => [t, count(t)]))
    const last = db.prepare('SELECT id, hash FROM audit_log ORDER BY id DESC LIMIT 1').get()
    return { integrity, counts, lastAudit: last ? { id: last.id, hash: String(last.hash).slice(0, 16) } : null }
  }
  finally { db.close() }
}
