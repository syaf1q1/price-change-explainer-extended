// AI answer for one product (PR-12, PR-15). Cached per product, date and set of approved prices; the
// call has a 25 s budget and falls back to the program's answer.
import { createHash } from 'node:crypto'
import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireUser } from '../../../utils/auth'
import { body } from '../../../utils/http'
import { explainSchema } from '../../../utils/schemas'
import { productReport } from '../../../utils/reports'
import { explain, type Answer } from '../../../utils/explain'
import { approvedPrices } from '../../../utils/workflow'
import { setting } from '../../../utils/config'
import { audit } from '../../../utils/audit'

const cache = new Map<string, { at: number, answer: Answer }>()

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['procurement', 'item_manager', 'admin'])
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d{1,18}$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad product number' })
  const { asOf, fresh } = await body(event, explainSchema)
  const rep = productReport(id, asOf)
  const stamp = createHash('sha256').update(JSON.stringify(approvedPrices().map(a => [a.id, a.effective_date]))).digest('hex').slice(0, 12)
  const key = `${id}|${rep.dates.asOf}|${stamp}|${setting('LLM_MODEL')}`
  const hit = cache.get(key)
  if (hit && !fresh && Date.now() - hit.at < 6 * 3600_000) return { ...hit.answer, cached: true }
  const answer = await explain(rep, { useAi: true, userId: user.id })
  if (answer.mode === 'ai') cache.set(key, { at: Date.now(), answer })
  audit({ action: 'ai.explain', entity: 'product', entityId: id, newValue: { asOf: rep.dates.asOf, mode: answer.mode, model: answer.meta.model, problems: answer.problems.length } }, event)
  return { ...answer, cached: false, keyRejected: answer.meta.fallbackCode === 'rejected_key' }
})
