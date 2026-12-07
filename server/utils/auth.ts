// Accounts and sessions (PR-6, PR-7).
// Passwords: argon2id (hash-wasm, no native module). Sessions: random 256-bit token in an httpOnly,
// sameSite=strict cookie (secure when COOKIE_SECURE=true, i.e. behind HTTPS); the database stores only
// its SHA-256. Failed logins lock the account after LOGIN_MAX_FAILURES for LOGIN_LOCK_MINUTES.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { argon2id, argon2Verify } from 'hash-wasm'
import { type H3Event, createError, deleteCookie, getCookie, setCookie } from 'h3'
import { getDb, nowIso } from './db'
import { settingBool, settingNumber } from './config'

export type Role = 'supplier' | 'item_manager' | 'procurement' | 'admin'
export const ROLES: Role[] = ['supplier', 'item_manager', 'procurement', 'admin']
export const ROLE_LABELS: Record<Role, string> = { supplier: 'Supplier', item_manager: 'Item manager', procurement: 'Procurement', admin: 'Administrator' }

export interface SessionUser { id: number, email: string, name: string, role: Role, vendor: string | null, vendorName: string | null, mustChangePassword: boolean }

export const COOKIE = 'pcx_session'

export async function hashPassword(pw: string): Promise<string> {
  return argon2id({ password: pw, salt: randomBytes(16), parallelism: 1, iterations: 2, memorySize: 19456, hashLength: 32, outputType: 'encoded' })
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  try { return await argon2Verify({ password: pw, hash }) }
  catch { return false }
}

// a real hash to compare against when the e-mail is unknown, so timing does not reveal which accounts exist
let dummyHash: string | null = null
export async function dummyVerify(pw: string): Promise<void> {
  dummyHash ??= await hashPassword('not-a-real-password-' + randomBytes(8).toString('hex'))
  await verifyPassword(pw, dummyHash)
}

/** Rules for a new password: at least 12 characters, not all the same kind, not the e-mail. */
export function passwordProblem(pw: string, email = ''): string | null {
  if (pw.length < 12) return 'Use at least 12 characters'
  if (pw.length > 128) return 'Use at most 128 characters'
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length
  if (kinds < 2) return 'Mix letters with numbers or symbols'
  if (email && pw.toLowerCase().includes(email.split('@')[0]!.toLowerCase())) return 'Do not use your e-mail name in the password'
  if (['password', '123456', 'qwerty', 'welcome'].some(w => pw.toLowerCase().includes(w))) return 'This password is too easy to guess'
  return null
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

export function createSession(event: H3Event, userId: number): void {
  const token = randomBytes(32).toString('base64url')
  const hours = settingNumber('SESSION_HOURS')
  const expires = new Date(Date.now() + hours * 3600_000)
  getDb().prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(sha(token), userId, nowIso(), expires.toISOString())
  setCookie(event, COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: settingBool('COOKIE_SECURE'), path: '/', expires })
}

export function destroySession(event: H3Event): void {
  const token = getCookie(event, COOKIE)
  if (token) getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token))
  deleteCookie(event, COOKIE, { path: '/' })
}

export function destroyUserSessions(userId: number): void {
  getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
}

export function sessionUser(event: H3Event): SessionUser | null {
  const token = getCookie(event, COOKIE)
  if (!token || token.length > 100) return null
  const row = getDb().prepare(`SELECT u.id, u.email, u.name, u.role, u.vendor, u.disabled, u.must_change_password, s.expires_at, v.name AS vendor_name
    FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN vendors v ON v.lifnr = u.vendor WHERE s.token_hash = ?`).get(sha(token)) as Record<string, unknown> | undefined
  if (!row || row.disabled || String(row.expires_at) < nowIso()) return null
  return { id: Number(row.id), email: String(row.email), name: String(row.name), role: row.role as Role, vendor: (row.vendor as string) ?? null, vendorName: (row.vendor_name as string) ?? null, mustChangePassword: !!row.must_change_password }
}

/** Every server route calls this (PR-7). Throws 401 when signed out and 403 for the wrong role. */
export function requireUser(event: H3Event, roles?: Role[]): SessionUser {
  const user = event.context.user as SessionUser | undefined
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Please sign in' })
  if (roles && !roles.includes(user.role)) throw createError({ statusCode: 403, statusMessage: 'Your account cannot do this' })
  if (user.mustChangePassword && !String(event.path).startsWith('/api/auth/')) throw createError({ statusCode: 403, statusMessage: 'Please change your password first' })
  return user
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Hourly housekeeping: expired sessions; read messages older than 180 days (PR-17 retention, docs/pdpa.md). */
export function cleanupSessions(): void {
  getDb().prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso())
  getDb().prepare('DELETE FROM outbox WHERE read_at IS NOT NULL AND created_at < ?').run(new Date(Date.now() - 180 * 86400_000).toISOString())
}
