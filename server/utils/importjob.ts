// Runs the legacy import with the folders from the settings (start-up, admin page, setup).
import { getDb } from './db'
import { legacyFolders } from './config'
import { runImport } from '../legacy/import'
import { invalidateLegacy } from './costing'
import { audit } from './audit'
import { log } from './log'

let running: Promise<unknown> | null = null

export async function importFromSettings(userId: number | null = null) {
  if (running) return { ok: false, message: 'An import is already running', runId: 0, counts: {} }
  const f = legacyFolders()
  if (!f.exports || !f.company) return { ok: false, message: 'The legacy folders are not set', runId: 0, counts: {} }
  const job = runImport(getDb(), f.exports, f.company, { sample: f.sample, userId })
  running = job
  try {
    const r = await job
    invalidateLegacy()
    audit({ action: r.ok ? 'import.run' : 'import.failed', entity: 'import_run', entityId: r.runId, newValue: r.ok ? r.counts : r.message, actorId: userId })
    log(r.ok ? 'info' : 'error', 'legacy import', { runId: r.runId, ok: r.ok, counts: r.counts })
    return r
  }
  finally {
    running = null
  }
}
