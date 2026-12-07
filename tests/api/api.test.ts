// End-to-end API checks against the built server: permissions (PR-6, PR-7), approval flow (PR-8),
// audit (PR-4), security headers and cross-site protection (PR-10), health (PR-2), AI fallback (PR-12).
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { startServer, Client, SETUP_TOKEN } from './server'

let srv: Awaited<ReturnType<typeof startServer>>
const ADMIN = { email: 'admin@api.test', password: 'Owner-Api-Check-2026!' }
const key = () => crypto.randomUUID().replace(/-/g, '')
const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)

beforeAll(async () => { srv = await startServer() }, 60_000)
afterAll(async () => { await srv?.stop() })

describe('health and first-run setup', () => {
  it('reports health without secrets', async () => {
    const r = await new Client(srv.base).get('/api/health')
    expect(r.status).toBe(200)
    expect(r.json.database.ok).toBe(true)
    expect(JSON.stringify(r.json)).not.toMatch(/sk-|password|token/i)
  })
  it('needs the setup token, then refuses a second setup', async () => {
    const c = new Client(srv.base)
    expect((await c.post('/api/setup/complete', { adminName: 'Admin', adminEmail: ADMIN.email, adminPassword: ADMIN.password })).status).toBe(403)
    expect((await c.post('/api/setup/complete', { setupToken: 'wrong-token', adminName: 'Admin', adminEmail: ADMIN.email, adminPassword: ADMIN.password })).status).toBe(403)
    const ok = await c.post('/api/setup/complete', { setupToken: SETUP_TOKEN, adminName: 'Admin', adminEmail: ADMIN.email, adminPassword: ADMIN.password })
    expect(ok.status).toBe(200)
    expect(ok.json.import.ok).toBe(true)
    const again = await new Client(srv.base).post('/api/setup/complete', { setupToken: SETUP_TOKEN, adminName: 'Second admin', adminEmail: 'second@api.test', adminPassword: ADMIN.password })
    expect(again.status).toBe(403)
  })
})

describe('sign-in and sessions', () => {
  it('gives the same message for an unknown account and a wrong password', async () => {
    const c = new Client(srv.base)
    const a = await c.post('/api/auth/login', { email: 'nobody@api.test', password: 'whatever-password-1' })
    const b = await c.post('/api/auth/login', { email: 'procurement@demo.test', password: 'wrong-password-123' })
    expect(a.status).toBe(401)
    expect(b.status).toBe(401)
    expect(a.json.statusMessage).toBe(b.json.statusMessage)
  })
  it('locks an account after repeated failures', async () => {
    const c = new Client(srv.base)
    const admin = new Client(srv.base)
    await admin.login(ADMIN.email, ADMIN.password)
    const created = await admin.post('/api/admin/users', { name: 'Lock test', email: 'lock@api.test', role: 'procurement', password: 'Quiet-Harbour-Gate-2026' })
    expect(created.status).toBe(201)
    for (let i = 0; i < 5; i++) expect((await c.post('/api/auth/login', { email: 'lock@api.test', password: 'not-the-password-1' })).status).toBe(401)
    expect((await c.post('/api/auth/login', { email: 'lock@api.test', password: 'Quiet-Harbour-Gate-2026' })).status).toBe(423)
    expect((await admin.req('PATCH', `/api/admin/users/${created.json.id}`, { unlock: true })).status).toBe(200)
    const ok = await c.post('/api/auth/login', { email: 'lock@api.test', password: 'Quiet-Harbour-Gate-2026' })
    expect(ok.status).toBe(200)
    // a new account must change the first password before anything else
    expect((await c.get('/api/products')).status).toBe(403)
  })
  it('sets a httpOnly, SameSite=Strict session cookie and ends it on sign-out', async () => {
    const c = new Client(srv.base)
    const r = await c.login('procurement@demo.test')
    const set = r.headers.get('set-cookie')!
    expect(set).toMatch(/HttpOnly/i)
    expect(set).toMatch(/SameSite=Strict/i)
    expect((await c.get('/api/products')).status).toBe(200)
    const old = c.cookie
    await c.post('/api/auth/logout')
    c.cookie = old
    expect((await c.get('/api/products')).status).toBe(401)
  })
})

describe('cross-site protection and headers', () => {
  it('refuses changes without the app header or from another site', async () => {
    const c = new Client(srv.base)
    expect((await c.req('POST', '/api/auth/login', { email: 'a@b.c', password: 'x' }, { 'x-requested-with': '' })).status).toBe(403)
    expect((await c.req('POST', '/api/auth/login', { email: 'a@b.c', password: 'x' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await c.req('POST', '/api/auth/login', { email: 'a@b.c', password: 'x' }, { origin: 'null' })).status).toBe(403)
  })
  it('sends security headers and a content security policy on pages', async () => {
    const r = await fetch(srv.base + '/login')
    expect(r.headers.get('x-frame-options')).toBe('DENY')
    expect(r.headers.get('x-content-type-options')).toBe('nosniff')
    const csp = r.headers.get('content-security-policy') ?? ''
    expect(csp).toMatch(/default-src 'self'/)
    expect(csp).not.toMatch(/unsafe-inline'[^;]*script|script-src[^;]*unsafe-inline/)
  })
  it('rejects oversized requests', async () => {
    const c = new Client(srv.base)
    const r = await c.post('/api/auth/login', { email: 'a@b.c', password: 'x'.repeat(70_000) })
    expect(r.status).toBe(413)
  })
})

describe('roles and data separation', () => {
  it('lets each role reach only its own pages', async () => {
    const sup = new Client(srv.base); await sup.login('harmoni@demo.test')
    const mgr = new Client(srv.base); await mgr.login('itemmanager@demo.test')
    const pro = new Client(srv.base); await pro.login('procurement@demo.test')
    expect((await sup.get('/api/manager/submissions')).status).toBe(403)
    expect((await sup.get('/api/products')).status).toBe(403)
    expect((await sup.get('/api/admin/users')).status).toBe(403)
    expect((await pro.get('/api/supplier/items')).status).toBe(403)
    expect((await pro.post('/api/manager/submissions/1/decision', { decision: 'approve' })).status).toBe(403)
    expect((await mgr.get('/api/admin/users')).status).toBe(403)
    expect((await new Client(srv.base).get('/api/products')).status).toBe(401)
  })
  it('shows a supplier only its own items and refuses an item it does not supply', async () => {
    const harmoni = new Client(srv.base); await harmoni.login('harmoni@demo.test')
    const taipei = new Client(srv.base); await taipei.login('taipei@demo.test')
    const h = (await harmoni.get('/api/supplier/items')).json.items.map((i: { material: string }) => i.material)
    const t = (await taipei.get('/api/supplier/items')).json.items.map((i: { material: string }) => i.material)
    const notHarmoni = t.find((m: string) => !h.includes(m))
    expect(notHarmoni).toBeTruthy()
    const r = await harmoni.post('/api/supplier/submissions', { material: notHarmoni, price: '1.00', currency: 'MYR', per: 1, effectiveDate: today(), reasonCode: 'metal', reason: 'Steel price up this quarter', idempotencyKey: key() })
    expect(r.status).toBe(403)
  })
  it('validates a submission field by field', async () => {
    const sup = new Client(srv.base); await sup.login('harmoni@demo.test')
    const r = await sup.post('/api/supplier/submissions', { material: '100009', price: '-3', currency: 'XXX', per: 7, effectiveDate: '2020-01-01', reasonCode: 'metal', reason: 'short', idempotencyKey: key() })
    expect(r.status).toBe(400)
    expect(Object.keys(r.json.data.fields)).toEqual(expect.arrayContaining(['price', 'currency', 'per', 'reason']))
  })
})

describe('submission, approval and re-costing', () => {
  it('runs the whole flow and records it in the audit trail', async () => {
    const sup = new Client(srv.base); await sup.login('harmoni@demo.test')
    const mgr = new Client(srv.base); await mgr.login('itemmanager@demo.test')
    const pro = new Client(srv.base); await pro.login('procurement@demo.test')
    const before = (await pro.get('/api/products')).json.products.find((p: { product: string }) => p.product === '200001')

    const k = key()
    const body = { material: '100009', price: '14.10', currency: 'MYR', per: 1, effectiveDate: today(), reasonCode: 'metal', reason: 'Stainless steel 304 coil price up 9% since October', idempotencyKey: k }
    const s1 = await sup.post('/api/supplier/submissions', body)
    expect(s1.status).toBe(201)
    const again = await sup.post('/api/supplier/submissions', body)
    expect(again.json).toMatchObject({ id: s1.json.id, duplicate: true })
    const dup = await sup.post('/api/supplier/submissions', { ...body, idempotencyKey: key() })
    expect(dup.status).toBe(409)

    // pending prices are not used yet
    expect((await pro.get('/api/products')).json.products.find((p: { product: string }) => p.product === '200001').recost).toBe(before.recost)
    // a rejection needs a note
    expect((await mgr.post(`/api/manager/submissions/${s1.json.id}/decision`, { decision: 'reject', note: '' })).status).toBe(400)
    const ok = await mgr.post(`/api/manager/submissions/${s1.json.id}/decision`, { decision: 'approve', note: '' })
    expect(ok.json.status).toBe('approved')
    expect((await mgr.post(`/api/manager/submissions/${s1.json.id}/decision`, { decision: 'reject', note: 'too late' })).status).toBe(409)

    const after = (await pro.get('/api/products')).json.products.find((p: { product: string }) => p.product === '200001')
    expect(Number(after.recost)).toBeGreaterThan(Number(before.recost))
    const rep = (await pro.get('/api/products/200001')).json.report
    const sId = `S${s1.json.id}`
    expect(rep.reasons[sId].text).toBe(body.reason)
    expect(rep.items.find((i: { material: string }) => i.material === '100009').driversSubmissions[0].reasonIds).toContain(sId)

    // the supplier is told (simulated e-mail)
    expect((await sup.get('/api/notifications')).json.messages[0].subject).toMatch(/approved/)
    // the SAP export file contains the approved price
    const exp = await mgr.post('/api/manager/sap-export')
    expect(exp.headers.get('x-row-count')).toBe('1')
    expect(String(exp.json)).toContain('100009')

    const admin = new Client(srv.base); await admin.login(ADMIN.email, ADMIN.password)
    const audit = (await admin.get('/api/audit')).json.entries.map((e: { action: string }) => e.action)
    expect(audit).toEqual(expect.arrayContaining(['submission.create', 'submission.approve', 'price.change', 'sap.export', 'login']))
    expect((await admin.get('/api/admin/system')).json.audit.ok).toBe(true)
  })

  it('gives the program answer when no AI key is set', async () => {
    const pro = new Client(srv.base); await pro.login('procurement@demo.test')
    const r = await pro.post('/api/products/200001/explain', {})
    expect(r.status).toBe(200)
    expect(r.json.mode).toBe('fallback')
    expect(r.json.headline).toMatch(/200001|RICE COOKER/i)
  })
})
