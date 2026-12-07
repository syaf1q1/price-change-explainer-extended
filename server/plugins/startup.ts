// Start-up and shutdown (PR-2): open the database and run migrations, import the legacy files when the
// database has none yet, create demonstration accounts only in sample mode, and close cleanly on stop.
import { getDb, closeDb } from '../utils/db'
import { setting, settingBool } from '../utils/config'
import { importFromSettings } from '../utils/importjob'
import { cleanupSessions } from '../utils/auth'
import { createDemoAccounts } from '../utils/demo'
import { log } from '../utils/log'
import { makeBackup, listBackups } from '../utils/backup'

export default defineNitroPlugin(async (nitro) => {
  try {
    const db = getDb()
    log('info', 'database ready', { mode: setting('APP_MODE') })
    const imported = db.prepare(`SELECT COUNT(*) AS n FROM import_runs WHERE status = 'ok'`).get() as { n: number }
    if (settingBool('IMPORT_ON_START') || imported.n === 0) await importFromSettings()
    if (settingBool('USE_SAMPLE_DATA') && settingBool('DEMO_ACCOUNTS')) await createDemoAccounts()
    cleanupSessions()
    // installed copy: one automatic backup a day, on start
    const last = listBackups()[0]
    if (setting('APP_MODE') === 'desktop' && (!last || Date.now() - Date.parse(last.created) > 24 * 3600_000)) makeBackup()
  }
  catch (e) {
    log('error', 'start-up failed', { error: (e as Error).message })
  }
  const timer = setInterval(() => { try { cleanupSessions() } catch { /* next time */ } }, 3600_000)
  timer.unref()
  nitro.hooks.hook('close', () => {
    clearInterval(timer)
    closeDb()
    log('info', 'stopped cleanly')
  })
})
