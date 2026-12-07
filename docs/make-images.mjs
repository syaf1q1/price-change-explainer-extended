// Regenerates docs/architecture.png (from docs/architecture.html) and the README screenshots.
//   npm run build; node docs/make-images.mjs
// Uses the installed Microsoft Edge (PW_CHANNEL, default msedge) and the built server with the sample
// data in a temporary folder. With LLM_API_KEY in .env the product screenshot shows a real AI answer.
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
await page.goto(pathToFileURL(resolve('docs/architecture.html')).href)
await page.screenshot({ path: 'docs/architecture.png', clip: { x: 0, y: 0, width: 1400, height: 900 } })
console.log('docs/architecture.png')

const key = process.env.LLM_API_KEY || (existsSync('.env') ? readFileSync('.env', 'utf8').match(/^LLM_API_KEY=([^\s#]*)/m)?.[1] : '') || ''
const port = 3988
const base = `http://127.0.0.1:${port}`
const appdata = mkdtempSync(join(tmpdir(), 'pcx-shots-'))
const serve = k => spawn(process.execPath, [resolve('.output/server/index.mjs')], {
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', APP_MODE: 'desktop', APPDATA: appdata, DATA_DIR: '',
    SAMPLE_DATA_DIR: resolve('sample_data'), LLM_API_KEY: k, LOG_LEVEL: 'error', RUN_LOG_DIR: join(appdata, 'logs') },
  stdio: 'ignore',
})
const stopped = c => new Promise(r => { c.once('exit', r); c.kill() })
// the pop-up as a new user sees it: no key set yet (nothing of the real key can appear in the picture)
let child = serve('')
const wait = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/api/health')).ok) return } catch { /* starting */ } await new Promise(r => setTimeout(r, 300)) } }
try {
  await wait()
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  const p = await ctx.newPage()
  // 1. first-run pop-up (installed copy): sample data ticked; the key field stays empty (a key is already set from .env)
  await p.goto(base + '/setup')
  await p.getByLabel(/built-in sample data/).check()
  await p.getByText('Found all 6 SAP export files').waitFor()
  await p.screenshot({ path: 'docs/screenshot_setup.png', fullPage: true })
  console.log('docs/screenshot_setup.png')
  await stopped(child)
  child = serve(key)
  await wait()
  // complete the setup through the API (the key, when available, goes straight from .env to this local server)
  const h = { 'content-type': 'application/json', 'x-requested-with': 'pcx', origin: base }
  if (!key) throw new Error('Put LLM_API_KEY in .env: the installed copy needs a key to finish setup')
  const done = await fetch(base + '/api/setup/complete', { method: 'POST', headers: h, body: JSON.stringify({ useSample: true, adminName: 'Demo owner', adminEmail: 'admin@demo.test', adminPassword: 'Shots-Only-Lantern-2026!' }) })
  if (!done.ok) throw new Error('setup failed: ' + (await done.text()))
  const login = async (email) => {
    await p.goto(base + '/login')
    await p.getByLabel('E-mail').fill(email)
    await p.getByLabel('Password').fill('Demo-Sample-2026!')
    await p.getByRole('button', { name: 'Sign in' }).click()
    await p.waitForURL(u => !u.pathname.endsWith('/login'))
  }
  const out = async (email) => { await p.getByRole('button', { name: 'Sign out' }).click(); await p.waitForURL(/login/) ; void email }
  // 2. supplier submits
  await login('harmoni@demo.test')
  await p.getByLabel('Item').selectOption('100009')
  await p.getByRole('textbox', { name: 'New price' }).fill('14.10')
  await p.getByLabel('Reason type').selectOption('metal')
  await p.getByLabel(/^Reason \(/).fill('Stainless steel 304 coil price up 9% since October')
  await p.getByRole('button', { name: 'Submit price' }).click()
  await p.getByText('sent to the item manager').waitFor()
  await p.screenshot({ path: 'docs/screenshot_supplier.png', fullPage: true })
  console.log('docs/screenshot_supplier.png')
  await out()
  // 3. item manager
  await login('itemmanager@demo.test')
  await p.getByRole('article').first().waitFor()
  await p.screenshot({ path: 'docs/screenshot_manager.png' })
  console.log('docs/screenshot_manager.png')
  await p.getByRole('button', { name: 'Approve', exact: true }).first().click()
  await p.getByText('approved. The supplier is told').waitFor()
  await out()
  await ctx.close()
} finally {
  await stopped(child)
}

// 4. procurement with the AI answer: restart the same data folder with the key (if any)
const child2 = spawn(process.execPath, [resolve('.output/server/index.mjs')], {
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', APP_MODE: 'desktop', APPDATA: appdata, DATA_DIR: '',
    SAMPLE_DATA_DIR: resolve('sample_data'), LLM_API_KEY: key, LOG_LEVEL: 'error', RUN_LOG_DIR: join(appdata, 'logs') },
  stdio: 'ignore',
})
try {
  await new Promise(r => setTimeout(r, 1500))
  await wait()
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  const p = await ctx.newPage()
  await p.goto(base + '/login')
  await p.getByLabel('E-mail').fill('procurement@demo.test')
  await p.getByLabel('Password').fill('Demo-Sample-2026!')
  await p.getByRole('button', { name: 'Sign in' }).click()
  await p.waitForURL(/products/)
  await p.screenshot({ path: 'docs/screenshot_products.png' })
  console.log('docs/screenshot_products.png')
  await p.goto(base + '/products/200001')
  await p.getByRole('button', { name: 'Explain this change' }).click()
  await p.getByText('Numbers come from the program').waitFor({ timeout: 40_000 })
  await p.screenshot({ path: 'docs/screenshot_report.png', fullPage: true, clip: { x: 0, y: 0, width: 1280, height: 1500 } })
  console.log('docs/screenshot_report.png')
  // phone layout
  await p.setViewportSize({ width: 390, height: 844 })
  await p.screenshot({ path: 'docs/screenshot_phone.png' })
  console.log('docs/screenshot_phone.png')
} finally {
  child2.kill()
  await browser.close()
}
