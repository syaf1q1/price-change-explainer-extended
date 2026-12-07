// Demonstration accounts: ONLY when the built-in sample is used (SUBMISSION 3.6). The password is stated
// in the README. A normal installation never has default accounts (PR-6).
import { getDb, nowIso } from './db'
import { hashPassword } from './auth'
import { audit } from './audit'

export const DEMO_PASSWORD = 'Demo-Sample-2026!'

export async function createDemoAccounts(): Promise<string[]> {
  const db = getDb()
  const made: string[] = []
  const hash = await hashPassword(DEMO_PASSWORD)
  const add = (email: string, name: string, role: string, vendor: string | null) => {
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return
    const id = db.prepare('INSERT INTO users (email, name, role, vendor, password_hash, created_at) VALUES (?,?,?,?,?,?)').run(email, name, role, vendor, hash, nowIso()).lastInsertRowid
    audit({ action: 'user.create', entity: 'user', entityId: Number(id), newValue: { role, vendor, demo: true }, reason: 'Demonstration account (sample data only)' })
    made.push(email)
  }
  const vendor = (word: string) => (db.prepare('SELECT lifnr FROM vendors WHERE name LIKE ? ORDER BY lifnr LIMIT 1').get(`%${word}%`) as { lifnr: string } | undefined)?.lifnr ?? null
  for (const [word, email, name] of [['HARMONI', 'harmoni@demo.test', 'Harmoni Industrial (demo)'], ['TAIPEI', 'taipei@demo.test', 'Taipei Thermal (demo)'], ['DONGGUAN', 'dongguan@demo.test', 'Dongguan Hengtai (demo)']] as const) {
    const v = vendor(word)
    if (v) add(email, name, 'supplier', v)
  }
  add('itemmanager@demo.test', 'Item manager (demo)', 'item_manager', null)
  add('procurement@demo.test', 'Procurement (demo)', 'procurement', null)
  return made
}
