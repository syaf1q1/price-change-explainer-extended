// Administration overview: imports, backups, AI usage, settings (key masked), audit chain check.
import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { getDb, todayMY } from '../../utils/db'
import { legacyFolders, maskedKey, setting, settingNumber, databasePath } from '../../utils/config'
import { listBackups } from '../../utils/backup'
import { verifyAuditChain } from '../../utils/audit'
import { spentToday } from '../../utils/llm'

export default defineEventHandler((event) => {
  requireUser(event, ['admin'])
  const db = getDb()
  const f = legacyFolders()
  return {
    imports: db.prepare('SELECT id, started_at, finished_at, status, sample, costing_date, counts, message FROM import_runs ORDER BY id DESC LIMIT 10').all(),
    backups: listBackups().slice(0, 10),
    ai: { model: setting('LLM_MODEL'), key: maskedKey(), spentTodayUsd: spentToday().toFixed(4), capUsd: settingNumber('LLM_DAILY_COST_CAP_USD'), callsToday: (db.prepare('SELECT COUNT(*) AS n FROM ai_calls WHERE day = ?').get(todayMY()) as { n: number }).n },
    settings: { mode: setting('APP_MODE'), sample: f.sample, exportsDir: f.sample ? 'built-in sample' : f.exports, companyDir: f.sample ? 'built-in sample' : f.company, database: databasePath(), flagPct: settingNumber('PRICE_CHANGE_FLAG_PCT'), cookieSecure: setting('COOKIE_SECURE') },
    audit: verifyAuditChain(),
  }
})
