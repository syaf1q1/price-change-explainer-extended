import { defineEventHandler } from 'h3'
import { destroySession } from '../../utils/auth'
import { audit } from '../../utils/audit'

export default defineEventHandler((event) => {
  if (event.context.user) audit({ action: 'logout', entity: 'user', entityId: (event.context.user as { id: number }).id }, event)
  destroySession(event)
  return { ok: true }
})
