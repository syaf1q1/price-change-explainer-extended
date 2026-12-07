// Every request: request ID, structured access log, size limit, API rate limit, security headers,
// cross-site check for state-changing requests (PR-2, PR-10, PR-11).
import { randomUUID } from 'node:crypto'
import { createError, defineEventHandler, getRequestHeader, setResponseHeader } from 'h3'
import { log } from '../utils/log'
import { hit } from '../utils/ratelimit'
import { settingBool, settingNumber } from '../utils/config'
import { clientIp, MAX_BODY_BYTES } from '../utils/http'

export default defineEventHandler((event) => {
  const incoming = getRequestHeader(event, 'x-request-id')
  const requestId = incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID()
  event.context.requestId = requestId
  setResponseHeader(event, 'X-Request-Id', requestId)

  // security headers (the Content-Security-Policy for pages is set in server/plugins/csp.ts)
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  setResponseHeader(event, 'X-Frame-Options', 'DENY')
  setResponseHeader(event, 'Referrer-Policy', 'same-origin')
  setResponseHeader(event, 'Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  setResponseHeader(event, 'Cross-Origin-Opener-Policy', 'same-origin')
  if (settingBool('COOKIE_SECURE')) setResponseHeader(event, 'Strict-Transport-Security', 'max-age=31536000')

  const started = performance.now()
  const path = event.path.split('?')[0]!
  event.node.res.once('finish', () => {
    const user = event.context.user as { id: number, role: string } | undefined
    log(event.node.res.statusCode >= 500 ? 'error' : 'info', 'request', {
      requestId, method: event.method, path, status: event.node.res.statusCode,
      ms: Math.round((performance.now() - started) * 10) / 10, userId: user?.id, role: user?.role,
    })
  })

  if (!path.startsWith('/api/')) return
  setResponseHeader(event, 'Cache-Control', 'no-store')

  // request size limit
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(event.method)) {
    const len = Number(getRequestHeader(event, 'content-length') ?? 0)
    if (len > MAX_BODY_BYTES) throw createError({ statusCode: 413, statusMessage: 'The request is too large' })
    if (getRequestHeader(event, 'transfer-encoding')) throw createError({ statusCode: 411, statusMessage: 'Send the request with a length' })
    // cross-site protection on top of sameSite=strict cookies: the request must come from this site
    const origin = getRequestHeader(event, 'origin')
    const host = getRequestHeader(event, 'x-forwarded-host') && settingBool('TRUST_PROXY') ? getRequestHeader(event, 'x-forwarded-host') : getRequestHeader(event, 'host')
    const originHost = (() => {
      try { return origin ? new URL(origin).host : null }
      catch { return 'invalid' } // e.g. "Origin: null" from a sandboxed page
    })()
    if (origin && host && originHost !== host) throw createError({ statusCode: 403, statusMessage: 'Cross-site request refused' })
    if (getRequestHeader(event, 'x-requested-with') !== 'pcx') throw createError({ statusCode: 403, statusMessage: 'Missing request header' })
  }

  // API rate limit per client address
  if (path !== '/api/health') {
    const wait = hit(`api:${clientIp(event)}`, settingNumber('API_RATE_PER_MINUTE'), 60_000)
    if (wait) {
      setResponseHeader(event, 'Retry-After', wait)
      throw createError({ statusCode: 429, statusMessage: 'Too many requests, please wait a moment' })
    }
  }
})
