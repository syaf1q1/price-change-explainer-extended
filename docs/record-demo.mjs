// Records the demo video (README): node docs/record-demo.mjs <output.webm>
// Runs the production build (npm run build first) on a fresh, empty data folder with the sample data, and walks
// through the main journey with captions on screen: first-run pop-up, a supplier submits a good reason and a
// vague one (the hard case), the item manager approves one and rejects the other, procurement asks the AI.
// The first-run pop-up is shown from a server WITHOUT a key, so no part of the key can appear in the video.
// Needs LLM_API_KEY in .env for the AI answer (one call, about US$0.004).
import { chromium } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve } from 'node:path'

const outFile = resolve(process.argv[2] ?? 'demo.webm')
const key = process.env.LLM_API_KEY || (existsSync('.env') ? readFileSync('.env', 'utf8').match(/^LLM_API_KEY=([^\s#]*)/m)?.[1] : '') || ''
if (!key) throw new Error('Put LLM_API_KEY in .env first')
const port = 3989
const base = `http://127.0.0.1:${port}`
const appdata = mkdtempSync(join(tmpdir(), 'pcx-demo-'))
const serve = k => spawn(process.execPath, [resolve('.output/server/index.mjs')], {
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', APP_MODE: 'desktop', APPDATA: appdata, DATA_DIR: '',
    SAMPLE_DATA_DIR: resolve('sample_data'), LLM_API_KEY: k, LOG_LEVEL: 'error', RUN_LOG_DIR: join(appdata, 'logs') },
  stdio: 'ignore',
})
const stopped = c => new Promise(r => { c.once('exit', r); c.kill() })
// DEMO_PACE stretches every pause and the typing speed (1 = brisk, 1.45 = easy to follow and still under 3 minutes); the AI wait is real time
const PACE = Number(process.env.DEMO_PACE || 1.45)
const sleep = ms => new Promise(r => setTimeout(r, ms * PACE))
const up = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/api/health')).ok) return } catch { /* starting */ } await sleep(300) } throw new Error('server did not start') }

const videoDir = mkdtempSync(join(tmpdir(), 'pcx-video-'))
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } } })
const p = await ctx.newPage()
const t0 = Date.now()
let firstCap = 0 // seconds into the recording when the first caption shows; the blank start is cut

// caption bar at the bottom of the screen (added by the recorder, not part of the app). The text is kept in
// sessionStorage and redrawn every 200 ms, so it survives page loads and sign-in redirects.
await ctx.addInitScript(() => {
  const draw = () => {
    if (!document.body) return
    const t = sessionStorage.getItem('demo-cap') || ''
    let el = document.getElementById('demo-cap')
    if (!el) {
      el = document.createElement('div')
      el.id = 'demo-cap'
      Object.assign(el.style, { position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', maxWidth: '1100px', zIndex: '9999',
        background: 'rgba(8,22,45,.92)', color: '#fff', font: '600 20px/1.35 "Segoe UI",system-ui,sans-serif', padding: '12px 22px',
        borderRadius: '12px', boxShadow: '0 6px 24px rgba(0,0,0,.3)', textAlign: 'center', pointerEvents: 'none' })
      document.body.appendChild(el)
    }
    if (el.textContent !== t) el.textContent = t
    el.style.display = t ? 'block' : 'none'
  }
  setInterval(draw, 200)
  document.addEventListener('DOMContentLoaded', draw)
})
let current = ''
async function cap(text, ms = 0) {
  current = text
  if (!firstCap) firstCap = (Date.now() - t0) / 1000
  for (let i = 0; i < 5; i++) {
    try { await p.evaluate(t => sessionStorage.setItem('demo-cap', t), text); break }
    catch { await sleep(300) } // page still loading
  }
  await sleep(250)
  if (ms) await sleep(ms)
}
const keepCap = () => cap(current)
async function go(path) { await p.goto(base + path); await p.waitForLoadState('networkidle').catch(() => {}); await keepCap() }
async function type(locator, text) { await locator.click(); await locator.pressSequentially(text, { delay: Math.round(30 * PACE) }) }
async function scrollTo(locator) { await locator.evaluate(e => e.scrollIntoView({ behavior: 'smooth', block: 'center' })); await sleep(900) }
async function scrollBy(px, steps = 6) { for (let i = 0; i < steps; i++) { await p.mouse.wheel(0, px / steps); await sleep(120) } await sleep(400) }
async function login(email) {
  await go('/login')
  await type(p.getByLabel('E-mail'), email)
  await type(p.getByLabel('Password'), 'Demo-Sample-2026!')
  await p.getByRole('button', { name: 'Sign in' }).click()
  await p.waitForURL(u => !u.pathname.endsWith('/login'))
  await sleep(1200)
  await keepCap()
}
async function signOut() { await p.getByRole('button', { name: 'Sign out' }).click(); await p.waitForURL(/login/) }

let child = serve('')
try {
  // 1. first run (no key on this server, so the key box is empty in the video)
  await up()
  await go('/setup')
  await cap('Price Change Explainer Extended (Scenario 2): suppliers submit prices with a reason, the item manager approves, procurement gets the explanation', 5500)
  await cap('First run: the user pastes their own AI key (tested before saving), picks the legacy folders or the sample data, and creates the administrator', 1500)
  await p.getByLabel(/built-in sample data/).check()
  await p.getByText('Found all 6 SAP export files').waitFor()
  await sleep(1500)
  await scrollTo(p.getByRole('heading', { name: '3. First administrator' }))
  await sleep(2500)
  // finish set-up off screen with the real key (it goes from .env straight to this local server)
  await stopped(child)
  child = serve(key)
  await up()
  const h = { 'content-type': 'application/json', 'x-requested-with': 'pcx', origin: base }
  const done = await fetch(base + '/api/setup/complete', { method: 'POST', headers: h, body: JSON.stringify({ useSample: true, adminName: 'Demo owner', adminEmail: 'admin@demo.test', adminPassword: 'Demo-Video-Lantern-2026!' }) })
  if (!done.ok) throw new Error('setup failed: ' + (await done.text()))

  // 2. supplier: a good reason
  await go('/login')
  await cap('A supplier signs in. It only ever sees its own items and prices (checked on the server)', 800)
  await login('harmoni@demo.test')
  await cap('Submit a new price: item, price, currency, price per 1/100/1000, effective date and a required reason', 1500)
  await p.getByLabel('Item').selectOption('100009')
  await sleep(500)
  await type(p.getByRole('textbox', { name: 'New price' }), '14.10')
  await p.getByLabel('Reason type').selectOption('metal')
  await type(p.getByLabel(/^Reason \(/), 'Stainless steel 304 coil price up 9% since October')
  await sleep(800)
  await p.getByRole('button', { name: 'Submit price' }).click()
  await p.getByText('sent to the item manager').waitFor()
  await cap('Saved as pending, and the item manager is notified', 2500)

  // 3. the hard case: a vague reason and a large jump
  const items = await p.evaluate(async () => (await (await fetch('/api/supplier/items')).json()).items)
  const other = items.find(i => i.material !== '100009' && i.latest && i.latest.currency === 'MYR') ?? items.find(i => i.material !== '100009')
  const newPrice = other.latest ? (Number(other.latest.price) * 1.4).toFixed(2) : '9.99'
  await cap('Hard case: the same supplier asks for 40% more with only "price up again" as the reason', 1200)
  await p.getByLabel('Item').selectOption(other.material)
  await type(p.getByRole('textbox', { name: 'New price' }), newPrice)
  if (other.latest) {
    await p.getByLabel('Currency').selectOption(other.latest.currency)
    await p.getByLabel('Price per').selectOption(String(other.latest.per))
  }
  await p.getByLabel('Reason type').selectOption({ index: 1 })
  await type(p.getByLabel(/^Reason \(/), 'price up again')
  await sleep(600)
  await p.getByRole('button', { name: 'Submit price' }).click()
  await p.getByText('sent to the item manager').waitFor()
  await scrollTo(p.getByRole('table', { name: 'Your submission history' }))
  await cap('The history keeps every submission and its status. Nothing is overwritten', 3000)
  await signOut()

  // 4. item manager
  await cap('The item manager reviews the queue', 300)
  await login('itemmanager@demo.test')
  await p.getByRole('article').first().waitFor()
  await keepCap()
  const vague = p.getByRole('article').filter({ hasText: 'price up again' })
  const good = p.getByRole('article').filter({ hasText: 'Stainless steel 304' })
  await scrollTo(vague)
  await cap('The program flags the large change and the vague reason, so the item manager does not have to spot them', 4500)
  await type(vague.getByLabel(/Note to the supplier/), 'Please tell us what caused the 40% increase (material, labour, freight...)')
  await vague.getByRole('button', { name: 'Reject' }).click()
  await p.getByRole('status').waitFor()
  await cap('Rejected with a note: the supplier is told why. A rejected price never reaches the cost', 3000)
  await scrollTo(good)
  await cap('The well-explained price is approved. It takes effect on its date and goes into the export for SAP', 1200)
  await good.getByRole('button', { name: 'Approve', exact: true }).click()
  await p.getByText('approved. The supplier is told').waitFor()
  await sleep(2200)
  await scrollTo(p.getByRole('button', { name: 'Export new approved prices for SAP' }))
  await cap('The system never writes to SAP: approved prices are exported as a CSV for the item manager to enter', 3500)
  await signOut()

  // 5. procurement and the AI
  await cap('Procurement asks: why did this product cost more?', 300)
  await login('procurement@demo.test')
  await cap('Every product re-costed: last year, SAP today (reproduced exactly) and with the approved prices', 4000)
  await p.getByRole('link', { name: '200001' }).click()
  await p.waitForURL(/products\/200001/)
  await sleep(1000)
  await cap('The rice cooker: the approved submission adds MYR 0.3175 on top of this year\'s price lists', 3500)
  await scrollTo(p.getByRole('button', { name: 'Explain this change' }))
  await p.getByRole('button', { name: 'Explain this change' }).click()
  await cap('The AI is called from the server only. While it works, the page shows progress; after 25 s it falls back to the program\'s own answer', 0)
  await p.getByText('Numbers come from the program').waitFor({ timeout: 45_000 })
  await sleep(800)
  await scrollTo(p.locator('#ai-h'))
  await scrollBy(120, 3)
  await cap('The answer groups the reasons into themes. Every chip is a real reason: R = price-list remark, S = approved submission', 5000)
  await scrollBy(260)
  await cap('Changes with no usable reason are listed as unexplained: the AI may not guess. Every id, number and quote is checked by the program', 5000)
  await scrollTo(p.getByRole('table', { name: 'Every supplier reason with its source' }).getByRole('row').filter({ hasText: 'Stainless steel 304' }))
  await cap('Each reason is traced to its source: here the supplier\'s submission, its effective date and approval time', 4500)
  await cap('Built with Nuxt: audit trail, backups, Docker and a Windows installer. Numbers come from the program, not the AI', 4500)
} finally {
  await stopped(child)
  await ctx.close()
  await browser.close()
}

// re-encode Playwright's recording smaller (VP9 WebM, plays in a GitHub README) with Playwright's own ffmpeg
const raw = readdirSync(videoDir).find(f => f.endsWith('.webm'))
const pwDir = join(process.env.LOCALAPPDATA || join(homedir(), '.cache'), 'ms-playwright')
const ffDir = readdirSync(pwDir).filter(d => d.startsWith('ffmpeg-')).sort().at(-1)
const ffmpeg = join(pwDir, ffDir, process.platform === 'win32' ? 'ffmpeg-win64.exe' : 'ffmpeg-linux')
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-ss', Math.max(0, firstCap - 0.2).toFixed(2), '-i', join(videoDir, raw), '-r', '15', '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-an', outFile + '.tmp.webm'])
renameSync(outFile + '.tmp.webm', outFile)
rmSync(videoDir, { recursive: true, force: true })
console.log(outFile)
