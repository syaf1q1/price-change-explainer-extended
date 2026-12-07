// One settings loader for every layout (PR-1, SUBMISSION 3.3 rule 6).
// Order: environment variables (developers, Docker) -> settings.json in the data folder (installed copy) -> defaults.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const SETTING_KEYS = [
  'APP_MODE', 'DATA_DIR', 'DATABASE_PATH', 'LEGACY_EXPORTS_DIR', 'LEGACY_COMPANY_DIR', 'USE_SAMPLE_DATA',
  'SAMPLE_DATA_DIR', 'IMPORT_ON_START', 'LLM_API_KEY', 'LLM_MODEL', 'LLM_BASE_URL', 'LLM_TIMEOUT_SECONDS',
  'LLM_MAX_RETRIES', 'LLM_REASONING_EFFORT', 'LLM_DAILY_COST_CAP_USD', 'LLM_USER_CALLS_PER_HOUR', 'LLM_PRICE_IN_PER_MTOK',
  'LLM_PRICE_OUT_PER_MTOK', 'COOKIE_SECURE', 'TRUST_PROXY', 'SETUP_TOKEN', 'PRICE_CHANGE_FLAG_PCT',
  'SESSION_HOURS', 'LOGIN_MAX_FAILURES', 'LOGIN_RATE_PER_MINUTE', 'LOGIN_LOCK_MINUTES', 'API_RATE_PER_MINUTE', 'LOG_LEVEL',
  'BACKUP_KEEP', 'DEMO_ACCOUNTS',
] as const
export type SettingKey = (typeof SETTING_KEYS)[number]

const DEFAULTS: Partial<Record<SettingKey, string>> = {
  APP_MODE: 'server',                 // server (Docker / from source) | desktop (installed copy)
  LLM_MODEL: 'gpt-5.6-luna',          // chosen by the evaluation (submission/evaluation.md)
  LLM_TIMEOUT_SECONDS: '25',          // PR-15: answer or fall back within 30 s
  LLM_MAX_RETRIES: '1',
  LLM_REASONING_EFFORT: 'low',       // reasoning models only (gpt-5*, o*): keeps answers inside the time limit
  LLM_DAILY_COST_CAP_USD: '2.00',     // PR-12 daily cost cap
  LLM_USER_CALLS_PER_HOUR: '20',      // PR-12 per-user rate limit
  LLM_PRICE_IN_PER_MTOK: '0.20',
  LLM_PRICE_OUT_PER_MTOK: '1.20',
  COOKIE_SECURE: 'false',             // set true behind HTTPS (PR-6)
  TRUST_PROXY: 'false',
  PRICE_CHANGE_FLAG_PCT: '30',        // PR-8 large-change flag
  SESSION_HOURS: '8',
  LOGIN_MAX_FAILURES: '5',
  LOGIN_LOCK_MINUTES: '15',
  LOGIN_RATE_PER_MINUTE: '10',       // sign-in attempts per client address per minute
  API_RATE_PER_MINUTE: '1200',      // per client address; an office behind one address shares it
  LOG_LEVEL: 'info',
  IMPORT_ON_START: 'true',
  BACKUP_KEEP: '14',
  DEMO_ACCOUNTS: 'false',
}

/** Business time zone: effective dates are calendar dates in Malaysia (UTC+8, no daylight saving). */
export const BUSINESS_TZ = 'Asia/Kuala_Lumpur'

export function defaultDataDir(): string {
  if (process.env.DATA_DIR) return resolve(process.env.DATA_DIR)
  if (process.env.APP_MODE === 'desktop') {
    const base = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
    return join(base, 'PriceChangeExplainerExtended')
  }
  return resolve('.data')
}

export function settingsPath(): string {
  return join(defaultDataDir(), 'settings.json')
}

let fileCache: { mtime: number, values: Record<string, string> } | null = null

function fileSettings(): Record<string, string> {
  const p = settingsPath()
  if (!existsSync(p)) return {}
  try {
    const raw = readFileSync(p, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const k of SETTING_KEYS) if (parsed[k] !== undefined && parsed[k] !== null) out[k] = String(parsed[k])
    fileCache = { mtime: Date.now(), values: out }
    return out
  }
  catch {
    return fileCache?.values ?? {}
  }
}

export function setting(key: SettingKey): string | undefined {
  const env = process.env[key]
  if (env !== undefined && env !== '') return env
  const file = fileSettings()[key]
  if (file !== undefined && file !== '') return file
  return DEFAULTS[key]
}

export function settingNumber(key: SettingKey): number {
  const n = Number(setting(key))
  return Number.isFinite(n) ? n : Number(DEFAULTS[key] ?? 0)
}

export function settingBool(key: SettingKey): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(setting(key) ?? '').toLowerCase())
}

export function dataDir(): string {
  const d = defaultDataDir()
  mkdirSync(d, { recursive: true })
  return d
}

export function databasePath(): string {
  return setting('DATABASE_PATH') ? resolve(setting('DATABASE_PATH')!) : join(dataDir(), 'app.db')
}

/** Folder of the bundled read-only sample (next to the program, or in the repository). */
export function sampleDir(): string {
  if (setting('SAMPLE_DATA_DIR')) return resolve(setting('SAMPLE_DATA_DIR')!)
  return resolve('sample_data')
}

export function legacyFolders(): { exports: string | null, company: string | null, sample: boolean } {
  if (settingBool('USE_SAMPLE_DATA')) {
    return { exports: join(sampleDir(), 'exports'), company: join(sampleDir(), 'company_files'), sample: true }
  }
  const e = setting('LEGACY_EXPORTS_DIR')
  const c = setting('LEGACY_COMPANY_DIR')
  return { exports: e ? resolve(e) : null, company: c ? resolve(c) : null, sample: false }
}

/** Write settings.json (installed copy only). The file lives outside the install folder. */
export function saveSettings(updates: Partial<Record<SettingKey, string>>): void {
  const p = settingsPath()
  mkdirSync(defaultDataDir(), { recursive: true })
  const current = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) as Record<string, string> : {}
  const next = { ...current, ...updates }
  writeFileSync(p + '.tmp', JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(p + '.tmp', p)
  fileCache = null
}

export function maskedKey(): string {
  const k = setting('LLM_API_KEY')
  if (!k) return 'not set'
  return k.length > 8 ? '••••••••' + k.slice(-4) : 'set'
}
