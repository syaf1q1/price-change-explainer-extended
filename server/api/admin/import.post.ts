// Run the legacy import again (PR-9). Reads the files only; the system's own data is kept.
import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { importFromSettings } from '../../utils/importjob'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['admin'])
  return importFromSettings(user.id)
})
