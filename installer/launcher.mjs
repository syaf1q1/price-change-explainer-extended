// Installed copy (Windows): starts the system on this computer only and opens the browser.
// Runs with the bundled node.exe:  node\node.exe launcher.mjs
// - listens on 127.0.0.1 only, on a free port from 3456 up
// - APP_MODE=desktop: settings and data in %APPDATA%\PriceChangeExplainerExtended, first-run pop-up
// - a second start just opens the browser at the running copy
import { createServer } from 'node:net'
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFile } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = join(process.env.APPDATA || join(process.env.USERPROFILE || '.', 'AppData', 'Roaming'), 'PriceChangeExplainerExtended')
mkdirSync(dataDir, { recursive: true })
const lockFile = join(dataDir, 'running.json')

const openBrowser = url => (process.env.PCX_NO_BROWSER ? undefined : execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }))

async function alive(port) {
  try { return (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) })).ok }
  catch { return false }
}
function free(port) {
  return new Promise((res) => {
    const s = createServer().once('error', () => res(false)).listen(port, '127.0.0.1', () => s.close(() => res(true)))
  })
}

if (existsSync(lockFile)) {
  try {
    const { port } = JSON.parse(readFileSync(lockFile, 'utf8'))
    if (await alive(port)) {
      console.log(`Already running: opening http://127.0.0.1:${port}`)
      openBrowser(`http://127.0.0.1:${port}/`)
      setTimeout(() => process.exit(0), 1500)
      await new Promise(() => {})
    }
  }
  catch { /* stale lock */ }
}

let port = 3456
while (!(await free(port)) && port < 3556) port++
Object.assign(process.env, {
  APP_MODE: 'desktop', HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'production',
  SAMPLE_DATA_DIR: join(here, 'sample_data'),
})
console.log('Price change explainer extended')
console.log(`Starting on http://127.0.0.1:${port} ... (data: ${dataDir})`)
await import(pathToFileURL(join(here, 'server', 'index.mjs')).href)
for (let i = 0; i < 120 && !(await alive(port)); i++) await new Promise(r => setTimeout(r, 250))
writeFileSync(lockFile, JSON.stringify({ port, pid: process.pid }))
const stop = () => { try { rmSync(lockFile, { force: true }) } catch { /* ignore */ } }
process.on('exit', stop)
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(s, () => process.exit(0))
console.log(`Running. Keep this window open while you use the system; close it to stop.`)
openBrowser(`http://127.0.0.1:${port}/`)
