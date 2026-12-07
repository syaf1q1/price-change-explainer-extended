import { createError, defineEventHandler } from 'h3'
import { z } from 'zod'
import { body } from '../../utils/http'
import { guardSetup, keyFingerprint, testedKeys } from '../../utils/setup'
import { testKey } from '../../utils/llm'
import { setting } from '../../utils/config'
import { hit } from '../../utils/ratelimit'

const schema = z.object({ apiKey: z.string().trim().min(20, 'Paste the whole key').max(300), model: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,80}$/).optional(), setupToken: z.string().max(200).optional() })

export default defineEventHandler(async (event) => {
  const b = await body(event, schema)
  guardSetup(event, b.setupToken, true)
  if (hit('test-key', 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tests, wait a minute' })
  const r = await testKey(b.apiKey, b.model || setting('LLM_MODEL')!)
  if (r.ok) testedKeys.add(keyFingerprint(b.apiKey))
  return r
})
