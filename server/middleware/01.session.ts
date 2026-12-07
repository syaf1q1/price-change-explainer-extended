// Loads the signed-in user (if any) for every request. Each API route then calls requireUser() with the
// roles it allows (PR-7); routes without a check are listed in ARCHITECTURE.md (health, login, setup).
import { defineEventHandler } from 'h3'
import { sessionUser } from '../utils/auth'

export default defineEventHandler((event) => {
  const path = event.path.split('?')[0]!
  if (path.startsWith('/_nuxt/') || path === '/api/health' || path === '/favicon.ico') return
  try {
    const u = sessionUser(event)
    if (u) event.context.user = u
  }
  catch {
    // database not reachable: routes that need a user will answer 401/503
  }
})
