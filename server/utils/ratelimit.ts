// In-memory sliding-window rate limits (PR-6 login, PR-11 API, PR-12 AI per user).
// One process serves the system (Docker or the installed copy), so memory is enough; a multi-instance
// deployment would move this to a shared store (see docs/runbook.md).
const buckets = new Map<string, number[]>()

/** Returns seconds to wait (0 = allowed) and records the hit when allowed. */
export function hit(key: string, limit: number, windowMs: number): number {
  const now = Date.now()
  const list = (buckets.get(key) ?? []).filter(t => now - t < windowMs)
  if (list.length >= limit) {
    buckets.set(key, list)
    return Math.ceil((windowMs - (now - list[0]!)) / 1000)
  }
  list.push(now)
  buckets.set(key, list)
  return 0
}

export function resetLimits(prefix = ''): void {
  for (const k of [...buckets.keys()]) if (k.startsWith(prefix)) buckets.delete(k)
}

setInterval(() => {
  const now = Date.now()
  for (const [k, v] of buckets) if (!v.some(t => now - t < 3600_000)) buckets.delete(k)
}, 600_000).unref()
