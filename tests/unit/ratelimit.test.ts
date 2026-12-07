import { describe, it, expect } from 'vitest'
import { hit, resetLimits } from '../../server/utils/ratelimit'

describe('rate limit', () => {
  it('allows the limit, then asks to wait', () => {
    resetLimits('t:')
    for (let i = 0; i < 10; i++) expect(hit('t:ip', 10, 60_000)).toBe(0)
    const wait = hit('t:ip', 10, 60_000)
    expect(wait).toBeGreaterThan(0)
    expect(wait).toBeLessThanOrEqual(60)
    expect(hit('t:other', 10, 60_000)).toBe(0)
  })
})
