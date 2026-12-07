// First-run setup guard (SUBMISSION 3.3): only while no administrator exists.
// Installed copy (APP_MODE=desktop): only from 127.0.0.1. Server (Docker): only with SETUP_TOKEN.
import { createHash } from 'node:crypto'
import { createError, type H3Event } from 'h3'
import { getDb } from './db'
import { setting } from './config'
import { isLocalRequest } from './http'
import { safeEqual } from './auth'

export const testedKeys = new Set<string>()
export const keyFingerprint = (k: string) => createHash('sha256').update(k).digest('hex')

export function setupNeeded(): boolean {
  return (getDb().prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin'`).get() as { n: number }).n === 0
}

export function guardSetup(event: H3Event, token?: string, allowAfterSetupForAdmin = false): void {
  const isAdmin = (event.context.user as { role?: string } | undefined)?.role === 'admin'
  if (!setupNeeded() && !(allowAfterSetupForAdmin && isAdmin)) throw createError({ statusCode: 403, statusMessage: 'Setup is already complete' })
  if (setting('APP_MODE') === 'desktop') {
    if (!isLocalRequest(event)) throw createError({ statusCode: 403, statusMessage: 'Setup is only allowed from this computer' })
    return
  }
  if (allowAfterSetupForAdmin && isAdmin) return
  const expected = setting('SETUP_TOKEN')
  if (!expected) throw createError({ statusCode: 403, statusMessage: 'Set SETUP_TOKEN in the environment to create the first administrator (see docs/runbook.md)' })
  if (!token || !safeEqual(token, expected)) throw createError({ statusCode: 403, statusMessage: 'The setup token is not correct' })
}
