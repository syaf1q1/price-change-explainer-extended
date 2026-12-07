// Backup and restore drill (PR-5): back up, change data, stop, restore, start again, and check that the
// data is exactly as it was at the backup and the audit trail is intact.
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { startServer, Client, SETUP_TOKEN } from './server'

const run = (script: string, args: string[], dataDir: string) =>
  execFileSync(process.execPath, [resolve('scripts', script), ...args], { env: { ...process.env, DATA_DIR: dataDir, DATABASE_PATH: '' }, encoding: 'utf8' })
const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
const submit = (c: Client, material: string, price: string) => c.post('/api/supplier/submissions', {
  material, price, currency: 'MYR', per: 1, effectiveDate: today(), reasonCode: 'metal', reason: 'Steel price up since October', idempotencyKey: crypto.randomUUID().replace(/-/g, ''),
})

describe('backup and restore', () => {
  it('restores the database exactly as it was at the backup', async () => {
    let srv = await startServer()
    const dir = srv.dataDir
    await new Client(srv.base).post('/api/setup/complete', { setupToken: SETUP_TOKEN, adminName: 'Owner', adminEmail: 'owner@drill.test', adminPassword: 'Granite-Lantern-2026!' })
    const sup = new Client(srv.base); await sup.login('harmoni@demo.test')
    const first = await submit(sup, '100009', '14.10')
    expect(first.status).toBe(201)

    const backup = JSON.parse(run('backup.mjs', [], dir))
    expect(backup.integrity).toBe('ok')

    const second = await submit(sup, '100010', '9.20') // made after the backup: must be gone after the restore
    expect(second.status).toBe(201)
    await srv.stop()

    const restored = JSON.parse(run('restore.mjs', [backup.backup, '--yes'], dir))
    expect(restored.matchesBackup).toBe(true)
    expect(restored.counts).toEqual(backup.counts)

    srv = await startServer({}, dir)
    const sup2 = new Client(srv.base); await sup2.login('harmoni@demo.test')
    const ids = (await sup2.get('/api/supplier/submissions')).json.submissions.map((s: { id: number }) => s.id)
    expect(ids).toContain(first.json.id)
    expect(ids).not.toContain(second.json.id)
    const admin = new Client(srv.base); await admin.login('owner@drill.test', 'Granite-Lantern-2026!')
    expect((await admin.get('/api/admin/system')).json.audit.ok).toBe(true)
    await srv.stop()
    expect(restored.to).toBe(join(dir, 'app.db'))
  }, 120_000)
})
