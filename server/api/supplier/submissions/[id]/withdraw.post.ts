import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireUser } from '../../../../utils/auth'
import { withdraw } from '../../../../utils/workflow'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier'])
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1) throw createError({ statusCode: 400, statusMessage: 'Bad submission number' })
  return withdraw(event, user, id)
})
