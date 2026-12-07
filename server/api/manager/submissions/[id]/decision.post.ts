import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireUser } from '../../../../utils/auth'
import { body } from '../../../../utils/http'
import { decisionSchema } from '../../../../utils/schemas'
import { decide } from '../../../../utils/workflow'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['item_manager'])
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1) throw createError({ statusCode: 400, statusMessage: 'Bad submission number' })
  const { decision, note } = await body(event, decisionSchema)
  return decide(event, user, id, decision, note)
})
