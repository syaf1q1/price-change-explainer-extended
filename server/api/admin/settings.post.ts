// Installed copy only: the administrator changes the AI key or the legacy folders after setup.
// On a server the settings come from the environment (docs/runbook.md), so this is refused there.
import { createError, defineEventHandler } from 'h3'
import { z } from 'zod'
import { join } from 'node:path'
import { requireUser } from '../../utils/auth'
import { body } from '../../utils/http'
import { saveSettings, setting, sampleDir } from '../../utils/config'
import { keyFingerprint, testedKeys } from '../../utils/setup'
import { describeFolders } from '../../legacy/import'
import { audit } from '../../utils/audit'
import { invalidateLegacy } from '../../utils/costing'

const schema = z.object({
  apiKey: z.string().trim().max(300).optional(),
  model: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,80}$/).optional(),
  useSample: z.boolean().optional(),
  exportsDir: z.string().trim().max(500).optional(),
  companyDir: z.string().trim().max(500).optional(),
})

export default defineEventHandler(async (event) => {
  requireUser(event, ['admin'])
  if (setting('APP_MODE') !== 'desktop') throw createError({ statusCode: 400, statusMessage: 'On a server, change the settings in the environment and restart (see the runbook)' })
  const b = await body(event, schema)
  const changes: Record<string, string> = {}
  if (b.apiKey) {
    if (!testedKeys.has(keyFingerprint(b.apiKey))) throw createError({ statusCode: 400, statusMessage: 'Press Test key first', data: { fields: { apiKey: 'Not tested yet' } } })
    changes.LLM_API_KEY = b.apiKey
  }
  if (b.model) changes.LLM_MODEL = b.model
  if (b.useSample !== undefined) {
    const f = b.useSample ? describeFolders(join(sampleDir(), 'exports'), join(sampleDir(), 'company_files')) : describeFolders(b.exportsDir || null, b.companyDir || null)
    if (!f.exports.ok || !f.company.ok) throw createError({ statusCode: 400, statusMessage: 'The folders are not complete', data: { fields: { exportsDir: f.exports.message, companyDir: f.company.message } } })
    Object.assign(changes, { USE_SAMPLE_DATA: b.useSample ? 'true' : 'false', LEGACY_EXPORTS_DIR: b.useSample ? '' : b.exportsDir!, LEGACY_COMPANY_DIR: b.useSample ? '' : b.companyDir! })
  }
  if (!Object.keys(changes).length) return { ok: true, changed: [] }
  saveSettings(changes)
  invalidateLegacy()
  const changed = Object.keys(changes)
  audit({ action: 'settings.change', entity: 'settings', newValue: { changed, model: changes.LLM_MODEL, sample: changes.USE_SAMPLE_DATA } }, event)
  return { ok: true, changed }
})
