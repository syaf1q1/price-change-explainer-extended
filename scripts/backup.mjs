// npm run backup: a consistent copy of the live database (safe while the app runs; SQLite VACUUM INTO).
// The app also makes one itself (Administration → Back up now, and daily on the installed copy).
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { backupDir, databasePath, inspect, stamp } from './paths.mjs'

const src = databasePath()
if (!existsSync(src)) { console.error(`No database at ${src}`); process.exit(1) }
mkdirSync(backupDir(), { recursive: true })
const out = join(backupDir(), `app-${stamp()}.db`)
const { DatabaseSync } = await import('node:sqlite')
const db = new DatabaseSync(src)
db.exec('PRAGMA busy_timeout = 10000')
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`)
db.close()
const info = await inspect(out)
console.log(JSON.stringify({ backup: out, bytes: statSync(out).size, ...info }, null, 2))
if (info.integrity !== 'ok') { console.error('The backup failed its integrity check'); process.exit(2) }
