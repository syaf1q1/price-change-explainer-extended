import { defineEventHandler } from 'h3'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setupNeeded } from '../../utils/setup'
import { legacyFolders, maskedKey, sampleDir, setting } from '../../utils/config'
import { isLocalRequest } from '../../utils/http'

export default defineEventHandler((event) => {
  const needed = setupNeeded()
  const desktop = setting('APP_MODE') === 'desktop'
  const isAdmin = (event.context.user as { role?: string } | undefined)?.role === 'admin'
  const f = legacyFolders()
  return {
    needed, mode: desktop ? 'desktop' : 'server', tokenRequired: !desktop, local: isLocalRequest(event),
    canEditSettings: desktop && isAdmin, keySet: setting('LLM_API_KEY') ? maskedKey() : '', model: setting('LLM_MODEL'),
    exportsDir: needed || isAdmin ? (f.sample ? '' : f.exports ?? '') : undefined,
    companyDir: needed || isAdmin ? (f.sample ? '' : f.company ?? '') : undefined,
    useSample: f.sample, sampleAvailable: existsSync(join(sampleDir(), 'exports')),
  }
})
