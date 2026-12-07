// Finish the first-run setup: save the settings (installed copy), create the first administrator, import.
import { createError, defineEventHandler } from 'h3'
import { join } from 'node:path'
import { body } from '../../utils/http'
import { setupSchema } from '../../utils/schemas'
import { guardSetup, keyFingerprint, testedKeys, setupNeeded } from '../../utils/setup'
import { saveSettings, setting, sampleDir } from '../../utils/config'
import { describeFolders } from '../../legacy/import'
import { getDb, nowIso, tx } from '../../utils/db'
import { createSession, hashPassword, passwordProblem } from '../../utils/auth'
import { audit } from '../../utils/audit'
import { importFromSettings } from '../../utils/importjob'

export default defineEventHandler(async (event) => {
  const b = await body(event, setupSchema)
  guardSetup(event, b.setupToken)
  const desktop = setting('APP_MODE') === 'desktop'
  if (desktop) {
    const key = b.apiKey?.trim() || ''
    if (!key && !setting('LLM_API_KEY')) throw createError({ statusCode: 400, statusMessage: 'Paste your AI key and press Test key', data: { fields: { apiKey: 'Required' } } })
    if (key && !testedKeys.has(keyFingerprint(key))) throw createError({ statusCode: 400, statusMessage: 'Press Test key first: the key must pass the test', data: { fields: { apiKey: 'Not tested yet' } } })
    const folders = b.useSample ? describeFolders(join(sampleDir(), 'exports'), join(sampleDir(), 'company_files')) : describeFolders(b.exportsDir || null, b.companyDir || null)
    if (!folders.exports.ok || !folders.company.ok) throw createError({ statusCode: 400, statusMessage: 'Choose the two folders or press Use sample data', data: { fields: { exportsDir: folders.exports.message, companyDir: folders.company.message } } })
    saveSettings({
      ...(key ? { LLM_API_KEY: key } : {}), ...(b.model ? { LLM_MODEL: b.model } : {}),
      USE_SAMPLE_DATA: b.useSample ? 'true' : 'false', DEMO_ACCOUNTS: b.useSample ? 'true' : 'false',
      LEGACY_EXPORTS_DIR: b.useSample ? '' : b.exportsDir!, LEGACY_COMPANY_DIR: b.useSample ? '' : b.companyDir!,
    })
  }
  const problem = passwordProblem(b.adminPassword, b.adminEmail)
  if (problem) throw createError({ statusCode: 400, statusMessage: problem, data: { fields: { adminPassword: problem } } })
  const hash = await hashPassword(b.adminPassword)
  const db = getDb()
  const id = tx(db, () => {
    if (!setupNeeded()) throw createError({ statusCode: 409, statusMessage: 'Setup is already complete' })
    const newId = Number(db.prepare(`INSERT INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, 'admin', ?, ?)`).run(b.adminEmail, b.adminName, hash, nowIso()).lastInsertRowid)
    audit({ action: 'setup.complete', entity: 'user', entityId: newId, actorId: newId, actorRole: 'admin', newValue: { mode: desktop ? 'desktop' : 'server', sample: b.useSample } }, event)
    return newId
  })
  createSession(event, id)
  const imp = await importFromSettings(id)
  if (desktop && b.useSample) {
    const { createDemoAccounts } = await import('../../utils/demo')
    await createDemoAccounts()
  }
  return { ok: true, import: { ok: imp.ok, message: imp.message } }
})
