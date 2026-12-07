// Content-Security-Policy for pages (PR-11). Nuxt puts a small inline script in each page (its start-up
// config); instead of allowing all inline scripts, the hash of each inline script on the page is listed.
import { createHash } from 'node:crypto'

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:response', (response) => {
    const html = typeof response.body === 'string' ? response.body : ''
    const hashes = new Set<string>()
    for (const m of html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")[^>]*>([\s\S]*?)<\/script>/g)) {
      if (m[1]) hashes.add(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
    }
    const csp = [
      "default-src 'self'",
      `script-src 'self' ${[...hashes].join(' ')}`.trim(),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
    response.headers = { ...(response.headers ?? {}), 'content-security-policy': csp }
  })
})
