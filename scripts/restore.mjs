// npm run restore -- <backup file> [--to <path>] [--yes]
// Restores a backup. STOP THE APP FIRST when restoring over the live database (docs/runbook.md).
// The current database is kept as backups/pre-restore-<time>.db so a restore can itself be undone.
// --to <path> restores to another file instead (a restore drill that does not touch the live data).
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { backupDir, databasePath, inspect, stamp } from './paths.mjs'

const args = process.argv.slice(2)
const file = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--to')
const toIdx = args.indexOf('--to')
const target = toIdx >= 0 ? resolve(args[toIdx + 1]) : databasePath()
if (!file) {
  console.error('Usage: npm run restore -- <backup file> [--to <path>] [--yes]')
  process.exit(1)
}
const src = existsSync(file) ? resolve(file) : join(backupDir(), file)
if (!existsSync(src)) { console.error(`Backup not found: ${file}`); process.exit(1) }
const before = await inspect(src)
if (before.integrity !== 'ok') { console.error('The backup is damaged; choose another one'); process.exit(2) }
const live = target === databasePath()
if (live && !args.includes('--yes')) {
  console.error(`This replaces the live database ${target}.\nStop the app first, then run again with --yes.`)
  process.exit(1)
}
if (existsSync(target)) {
  mkdirSync(backupDir(), { recursive: true })
  const keep = join(backupDir(), `pre-restore-${stamp()}.db`)
  copyFileSync(target, keep)
  console.error(`Current database kept as ${keep}`)
}
for (const ext of ['-wal', '-shm']) rmSync(target + ext, { force: true })
copyFileSync(src, target)
const after = await inspect(target)
const same = JSON.stringify(after.counts) === JSON.stringify(before.counts) && after.lastAudit?.hash === before.lastAudit?.hash
console.log(JSON.stringify({ restored: src, to: target, ...after, matchesBackup: same }, null, 2))
process.exit(after.integrity === 'ok' && same ? 0 : 2)
