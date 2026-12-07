// Starts the built server (.output) on a free port with a temporary data folder and the sample data.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const SETUP_TOKEN = 'api-test-setup-token-0123456789'
export const DEMO_PASSWORD = 'Demo-Sample-2026!'

async function freePort(): Promise<number> {
  return new Promise((res) => {
    const s = createServer().listen(0, () => {
      const p = (s.address() as { port: number }).port
      s.close(() => res(p))
    })
  })
}

export async function startServer(extraEnv: Record<string, string> = {}, useDataDir?: string): Promise<{ base: string, dataDir: string, stop: () => Promise<void> }> {
  const entry = resolve('.output/server/index.mjs')
  if (!existsSync(entry)) throw new Error('Run "npm run build" before the API tests')
  const port = await freePort()
  const dataDir = useDataDir ?? mkdtempSync(join(tmpdir(), 'pcx-api-'))
  const child: ChildProcess = spawn(process.execPath, [entry], {
    cwd: tmpdir(), // a different folder on purpose: the server must not depend on the working folder
    env: {
      ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', APP_MODE: 'server', DATA_DIR: dataDir,
      USE_SAMPLE_DATA: 'true', DEMO_ACCOUNTS: 'true', SAMPLE_DATA_DIR: resolve('sample_data'), SETUP_TOKEN, LLM_API_KEY: '', LOG_LEVEL: 'error',
      API_RATE_PER_MINUTE: '10000', LOGIN_RATE_PER_MINUTE: '1000', ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout!.on('data', (d) => { output += d })
  child.stderr!.on('data', (d) => { output += d })
  const base = `http://127.0.0.1:${port}`
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(base + '/api/health')
      // ready once the start-up import of the legacy files has finished
      if (r.ok && (await r.json()).legacyImport?.status !== 'running') break
    }
    catch { /* not up yet */ }
    if (child.exitCode !== null) throw new Error('Server stopped: ' + output)
    await new Promise(r => setTimeout(r, 200))
  }
  return {
    base, dataDir,
    stop: () => new Promise((res) => {
      if (child.exitCode !== null) return res()
      child.once('exit', () => res())
      child.kill()
    }),
  }
}

/** A browser-like client: keeps its session cookie and sends the headers the server requires. */
export class Client {
  cookie = ''
  constructor(public base: string) {}
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { origin: this.base, 'x-requested-with': 'pcx', ...headers }
    if (this.cookie) h.cookie = this.cookie
    if (body !== undefined) h['content-type'] = 'application/json'
    const r = await fetch(this.base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
    const set = r.headers.get('set-cookie')
    if (set) this.cookie = set.split(';')[0]!.endsWith('=') ? '' : set.split(';')[0]!
    const text = await r.text()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper: responses of every shape
    let json: any
    try { json = JSON.parse(text) }
    catch { json = text }
    return { status: r.status, json, headers: r.headers }
  }
  get(path: string) { return this.req('GET', path) }
  post(path: string, body: unknown = {}) { return this.req('POST', path, body) }
  async login(email: string, password = DEMO_PASSWORD) {
    const r = await this.post('/api/auth/login', { email, password })
    if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.json)}`)
    return r
  }
}
