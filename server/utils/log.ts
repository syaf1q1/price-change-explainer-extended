// Structured logs (PR-2): one JSON object per line on the console, with the request ID.
// Never log secrets, passwords, cookies, API keys, e-mail addresses or supplier free text (PR-11).
import { setting } from './config'

type Level = 'debug' | 'info' | 'warn' | 'error'
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 }
const REDACT = /(password|token|cookie|authorization|api[_-]?key|secret|email|reason|remark)/i

function clean(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(fields)) {
    if (REDACT.test(k)) continue
    if (typeof v === 'string') out[k] = v.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***').slice(0, 500)
    else out[k] = v
  }
  return out
}

export function log(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  const min = ORDER[(setting('LOG_LEVEL') as Level) ?? 'info'] ?? 20
  if (ORDER[level] < min) return
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...clean(fields) })
  if (level === 'error' || level === 'warn') process.stderr.write(line + '\n')
  else process.stdout.write(line + '\n')
}
