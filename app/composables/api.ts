// One way to call the server: every request carries the header the server requires on changes (CSRF
// protection together with the SameSite cookie and the Origin check).
export const api = $fetch.create({ headers: { 'x-requested-with': 'pcx' }, credentials: 'same-origin', retry: 0 })

interface FetchErr { data?: { statusMessage?: string, message?: string, data?: { fields?: Record<string, string> } }, statusMessage?: string, statusCode?: number }

export function errMessage(e: unknown): string {
  const x = e as FetchErr
  if (x?.statusCode === 401) return 'Your session has ended. Sign in again.'
  return x?.data?.statusMessage || x?.data?.message || x?.statusMessage || 'Something went wrong. Try again.'
}
export function errFields(e: unknown): Record<string, string> {
  return (e as FetchErr)?.data?.data?.fields ?? {}
}

export type Role = 'supplier' | 'item_manager' | 'procurement' | 'admin'
export interface Me { id: number, name: string, email: string, role: Role, vendor: string | null, vendorName: string | null, mustChangePassword: boolean }
export const ROLE_LABELS: Record<Role, string> = { supplier: 'Supplier', item_manager: 'Item manager', procurement: 'Procurement', admin: 'Administrator' }
export const HOME: Record<Role, string> = { supplier: '/supplier', item_manager: '/manager', procurement: '/products', admin: '/admin' }

export function useMe() {
  return useState<{ loaded: boolean, user: Me | null, unread: number, setupNeeded: boolean }>('me', () => ({ loaded: false, user: null, unread: 0, setupNeeded: false }))
}
export async function refreshMe() {
  const me = useMe()
  try {
    const r = await api<{ user: Me | null, unread?: number, setupNeeded: boolean }>('/api/auth/me')
    me.value = { loaded: true, user: r.user, unread: r.unread ?? 0, setupNeeded: r.setupNeeded }
  }
  catch {
    me.value = { loaded: true, user: null, unread: 0, setupNeeded: false }
  }
  return me.value
}

/** Money and percentages exactly as the server sent them (strings), with a sign and thousands separators. */
export function fmt(v: string | number | null | undefined, dp = 4): string {
  if (v === null || v === undefined || v === '') return '–'
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  return n.toLocaleString('en-MY', { minimumFractionDigits: dp, maximumFractionDigits: dp })
}
export function signed(v: string | number | null | undefined, dp = 4): string {
  if (v === null || v === undefined) return '–'
  const n = Number(v)
  return (n > 0 ? '+' : '') + fmt(v, dp)
}
export function pctText(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '–'
  const n = Number(v)
  return (n > 0 ? '+' : '') + n.toFixed(1) + '%'
}
export const cls = (v: string | number | null | undefined) => (v === null || v === undefined || Number(v) === 0 ? '' : Number(v) > 0 ? 'up' : 'down')
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' }) : '–')
export const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32).padEnd(16, '0')
