import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { makeBackup } from '../../utils/backup'
import { audit } from '../../utils/audit'

export default defineEventHandler((event) => {
  requireUser(event, ['admin'])
  const b = makeBackup()
  audit({ action: 'backup.create', entity: 'backup', entityId: b.file, newValue: { bytes: b.bytes } }, event)
  return b
})
