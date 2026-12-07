import { type H3Event, createError, readBody, getRequestIP, getRequestHeader } from 'h3'
import type { z } from 'zod'
import { zodMessages } from './schemas'
import { settingBool } from './config'

export const MAX_BODY_BYTES = 64 * 1024

/** Read and validate a JSON body with a zod schema; 400 with plain-language field messages on failure. */
export async function body<T extends z.ZodType>(event: H3Event, schema: T): Promise<z.infer<T>> {
  let raw: unknown
  try { raw = await readBody(event) }
  catch { throw createError({ statusCode: 400, statusMessage: 'The request could not be read' }) }
  const r = schema.safeParse(raw ?? {})
  if (!r.success) {
    const fields = zodMessages(r.error)
    throw createError({ statusCode: 400, statusMessage: Object.values(fields)[0] ?? 'Check the form', data: { fields } })
  }
  return r.data
}

export function clientIp(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: settingBool('TRUST_PROXY') }) ?? 'unknown'
}

export function isLocalRequest(event: H3Event): boolean {
  const ip = getRequestIP(event) ?? ''
  const host = (getRequestHeader(event, 'host') ?? '').replace(/:\d+$/, '')
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) && ['127.0.0.1', 'localhost', '[::1]'].includes(host)
}
