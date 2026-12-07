// Backups (PR-5): a consistent copy of the live database with SQLite's VACUUM INTO, written to the
// data folder's backups/ directory (a Docker volume or %APPDATA%). Restore: scripts/restore.mjs while the
// system is stopped (docs/runbook.md). The newest BACKUP_KEEP copies are kept.
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from './db'
import { dataDir, settingNumber } from './config'

export function backupDir(): string {
  const d = join(dataDir(), 'backups')
  mkdirSync(d, { recursive: true })
  return d
}

export function listBackups(): { file: string, bytes: number, created: string }[] {
  return readdirSync(backupDir()).filter(f => /^app-\d{8}-\d{6}\.db$/.test(f)).sort().reverse()
    .map(f => ({ file: f, bytes: statSync(join(backupDir(), f)).size, created: statSync(join(backupDir(), f)).mtime.toISOString() }))
}

export function makeBackup(): { file: string, bytes: number } {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const file = `app-${stamp}.db`
  const path = join(backupDir(), file)
  getDb().exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`)
  const keep = Math.max(1, settingNumber('BACKUP_KEEP'))
  for (const old of listBackups().slice(keep)) rmSync(join(backupDir(), old.file), { force: true })
  return { file, bytes: statSync(path).size }
}
